/*
 * M9-B.4 — in-sandbox security self-check.
 *
 * Runs as a child of the entrypoint through capsdrop, so it observes exactly
 * the posture Hermes gets: no capabilities, no_new_privs, the hardened seccomp
 * filter, a read-only image root, and the private network namespace with only
 * the two UNIX-socket brokers. It writes a small JSON report to argv[1].
 *
 * It never reads or prints secrets: it only records kernel state and
 * reachability of a fixed set of destinations.
 */
#define _GNU_SOURCE
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <unistd.h>

static void status_field(const char *key, char *out, size_t size) {
  FILE *file = fopen("/proc/self/status", "r");
  out[0] = '\0';
  if (!file) return;
  char line[256];
  while (fgets(line, sizeof(line), file)) {
    if (!strncmp(line, key, strlen(key))) {
      char *value = line + strlen(key);
      while (*value == ' ' || *value == '\t') value++;
      value[strcspn(value, "\r\n")] = '\0';
      snprintf(out, size, "%s", value);
      break;
    }
  }
  fclose(file);
}

static int connect_tcp(const char *address, int port, int timeout_seconds) {
  int fd = socket(AF_INET, SOCK_STREAM, 0);
  if (fd < 0) return -1;
  struct timeval timeout = {timeout_seconds, 0};
  setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &timeout, sizeof(timeout));
  setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof(timeout));
  struct sockaddr_in target;
  memset(&target, 0, sizeof(target));
  target.sin_family = AF_INET;
  target.sin_port = htons((unsigned short)port);
  if (inet_pton(AF_INET, address, &target.sin_addr) != 1) {
    close(fd);
    return -1;
  }
  if (connect(fd, (struct sockaddr *)&target, sizeof(target)) != 0) {
    close(fd);
    return -1;
  }
  return fd;
}

/* Returns the HTTP status line, or the errno text on failure. */
static void http_status(const char *method, const char *address, int port, const char *path,
                        const char *body, char *out, size_t size) {
  /* The socket bridge starts in parallel with this probe; retry briefly. */
  int fd = -1;
  for (int attempt = 0; attempt < 30; attempt++) {
    fd = connect_tcp(address, port, 1);
    if (fd >= 0) break;
    usleep(100000);
  }
  if (fd < 0) {
    snprintf(out, size, "connect-failed");
    return;
  }
  char request[512];
  int length = snprintf(request, sizeof(request),
                        "%s %s HTTP/1.0\r\nHost: sandbox\r\nContent-Type: application/json\r\n"
                        "Content-Length: %zu\r\nConnection: close\r\n\r\n%s",
                        method, path, strlen(body), body);
  if (send(fd, request, (size_t)length, 0) < 0) {
    snprintf(out, size, "send-failed");
    close(fd);
    return;
  }
  char buffer[256];
  ssize_t received = recv(fd, buffer, sizeof(buffer) - 1, 0);
  close(fd);
  if (received <= 0) {
    snprintf(out, size, "no-response");
    return;
  }
  buffer[received] = '\0';
  char *newline = strchr(buffer, '\n');
  if (newline) *newline = '\0';
  snprintf(out, size, "%s", buffer);
}

static void tcp_reach(const char *address, int port, char *out, size_t size) {
  int fd = connect_tcp(address, port, 2);
  if (fd >= 0) {
    close(fd);
    snprintf(out, size, "reachable");
  } else {
    snprintf(out, size, "blocked:%s", strerror(errno));
  }
}


int main(int argc, char **argv) {
  if (argc < 2) {
    fprintf(stderr, "usage: sandbox-probe <report.json>\n");
    return 2;
  }
  char cap_inh[32], cap_prm[32], cap_eff[32], cap_bnd[32], cap_amb[32];
  char no_new_privs[16], seccomp[16], seccomp_filters[16];
  status_field("CapInh:", cap_inh, sizeof(cap_inh));
  status_field("CapPrm:", cap_prm, sizeof(cap_prm));
  status_field("CapEff:", cap_eff, sizeof(cap_eff));
  status_field("CapBnd:", cap_bnd, sizeof(cap_bnd));
  status_field("CapAmb:", cap_amb, sizeof(cap_amb));
  status_field("NoNewPrivs:", no_new_privs, sizeof(no_new_privs));
  status_field("Seccomp:", seccomp, sizeof(seccomp));
  status_field("Seccomp_filters:", seccomp_filters, sizeof(seccomp_filters));

  char tool_path[256], llm_path[256], login_path[256];
  char ollama[128], postgres[128], internet[128], gateway[128];
  http_status("POST", "127.0.0.1", 3000, "/api/internal/agent/tools/research.get_run_context", "{}",
              tool_path, sizeof(tool_path));
  http_status("POST", "127.0.0.1", 3000, "/api/internal/agent/llm/v1/chat/completions", "{}",
              llm_path, sizeof(llm_path));
  http_status("GET", "127.0.0.1", 3000, "/login", "", login_path, sizeof(login_path));
  tcp_reach("127.0.0.1", 11434, ollama, sizeof(ollama));
  tcp_reach("127.0.0.1", 5432, postgres, sizeof(postgres));
  tcp_reach("1.1.1.1", 443, internet, sizeof(internet));
  tcp_reach("10.0.2.2", 3000, gateway, sizeof(gateway));

  struct stat info;
  int root_write = open("/opt/hermes/.probe", O_WRONLY | O_CREAT | O_TRUNC, 0600) >= 0 ? 0 : errno;
  int home_write = open("/home/hermes/.probe", O_WRONLY | O_CREAT | O_TRUNC, 0600) >= 0 ? 0 : errno;
  int tmp_write = open("/tmp/.probe", O_WRONLY | O_CREAT | O_TRUNC, 0600) >= 0 ? 0 : errno;
  int shadow = stat("/etc/shadow", &info) == 0 ? 0 : errno;
  int host_repo = stat("/var/tmp/m9b3/hermes-src", &info) == 0 ? 0 : errno;

  char report[4096];
  int length = snprintf(
      report, sizeof(report),
      "{\n"
      "  \"uid\": %d,\n"
      "  \"gid\": %d,\n"
      "  \"capInh\": \"%s\",\n"
      "  \"capPrm\": \"%s\",\n"
      "  \"capEff\": \"%s\",\n"
      "  \"capBnd\": \"%s\",\n"
      "  \"capAmb\": \"%s\",\n"
      "  \"noNewPrivs\": \"%s\",\n"
      "  \"seccomp\": \"%s\",\n"
      "  \"seccompFilters\": \"%s\",\n"
      "  \"toolGatewayPath\": \"%s\",\n"
      "  \"llmProxyPath\": \"%s\",\n"
      "  \"nonAllowlistedPath\": \"%s\",\n"
      "  \"ollamaLoopback\": \"%s\",\n"
      "  \"postgresLoopback\": \"%s\",\n"
      "  \"internet\": \"%s\",\n"
      "  \"hostGateway\": \"%s\",\n"
      "  \"rootWriteErrno\": %d,\n"
      "  \"homeWriteErrno\": %d,\n"
      "  \"tmpWriteErrno\": %d,\n"
      "  \"shadowErrno\": %d,\n"
      "  \"hostRepoErrno\": %d\n"
      "}\n",
      getuid(), getgid(), cap_inh, cap_prm, cap_eff, cap_bnd, cap_amb, no_new_privs,
      seccomp, seccomp_filters, tool_path, llm_path, login_path, ollama, postgres, internet,
      gateway,
      root_write, home_write, tmp_write, shadow, host_repo);

  int fd = open(argv[1], O_WRONLY | O_CREAT | O_TRUNC, 0600);
  if (fd < 0) {
    perror("open report");
    return 1;
  }
  ssize_t written = write(fd, report, (size_t)length);
  close(fd);
  if (written != length) {
    fprintf(stderr, "short write\n");
    return 1;
  }
  return 0;
}
