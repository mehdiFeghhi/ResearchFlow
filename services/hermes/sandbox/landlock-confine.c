/*
 * M9-B.5 — Landlock mandatory access control for the Hermes sandbox.
 *
 * AppArmor cannot be enforced on the development host (the kernel refuses an
 * unprivileged profile load and the systemd user manager cannot attach a
 * profile), and SELinux is not present. Landlock is a stackable Linux LSM that
 * an unprivileged process can self-apply after setting no_new_privs. It is
 * enforced by the kernel, inherited across exec, and cannot be relaxed by the
 * confined process.
 *
 * This helper:
 *   1. pins the process to a bounded set of CPUs (sched_setaffinity), which is
 *      the enforced CPU ceiling when the cgroup cpu controller is unavailable;
 *   2. applies the Landlock filesystem, TCP port and scope policy;
 *   3. writes runtime-facts.json so the host driver can verify the posture of
 *      the live sandbox; and
 *   4. execs the target process.
 *
 * It never reads secrets and never grants access: a path or port that is not
 * explicitly allowed is denied.
 */
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <linux/landlock.h>
#include <sched.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/prctl.h>
#include <sys/syscall.h>
#include <sys/types.h>
#include <unistd.h>

#ifndef SYS_landlock_create_ruleset
#define SYS_landlock_create_ruleset 444
#define SYS_landlock_add_rule 445
#define SYS_landlock_restrict_self 446
#endif

/* Access rights not present in the 5.15 userspace headers of the build host. */
#ifndef LANDLOCK_ACCESS_FS_REFER
#define LANDLOCK_ACCESS_FS_REFER (1ULL << 13)
#endif
#ifndef LANDLOCK_ACCESS_FS_TRUNCATE
#define LANDLOCK_ACCESS_FS_TRUNCATE (1ULL << 14)
#endif
#ifndef LANDLOCK_ACCESS_NET_BIND_TCP
#define LANDLOCK_ACCESS_NET_BIND_TCP (1ULL << 0)
#endif
#ifndef LANDLOCK_ACCESS_NET_CONNECT_TCP
#define LANDLOCK_ACCESS_NET_CONNECT_TCP (1ULL << 1)
#endif
#ifndef LANDLOCK_SCOPE_ABSTRACT_UNIX_SOCKET
#define LANDLOCK_SCOPE_ABSTRACT_UNIX_SOCKET (1ULL << 0)
#endif
#ifndef LANDLOCK_SCOPE_SIGNAL
#define LANDLOCK_SCOPE_SIGNAL (1ULL << 1)
#endif
#ifndef LANDLOCK_RULE_NET_PORT
#define LANDLOCK_RULE_NET_PORT 2
#endif
#ifndef LANDLOCK_CREATE_RULESET_VERSION
#define LANDLOCK_CREATE_RULESET_VERSION (1U << 0)
#endif

#define ACCESS_ALL_FS ((1ULL << 13) - 1) /* ABI 1: bits 0..12 */
#define ERR_EXIT(status)                                                       \
  do {                                                                         \
    fprintf(stderr, "landlock-confine: %s\n", (status));                       \
    return 1;                                                                  \
  } while (0)

struct net_port_attr {
  uint64_t allowed_access;
  uint64_t port;
} __attribute__((packed));

static int landlock_create_ruleset(const void *attr, size_t size,
                                   uint32_t flags) {
  return (int)syscall(SYS_landlock_create_ruleset, attr, size, flags);
}

static int landlock_add_rule(int ruleset_fd, int rule_type, const void *attr,
                             uint32_t flags) {
  return (int)syscall(SYS_landlock_add_rule, ruleset_fd, rule_type, attr,
                      flags);
}

static int landlock_restrict_self(int ruleset_fd, uint32_t flags) {
  return (int)syscall(SYS_landlock_restrict_self, ruleset_fd, flags);
}

static int abi_version(void) {
  int version = landlock_create_ruleset(NULL, 0, LANDLOCK_CREATE_RULESET_VERSION);
  return version;
}

/* Rights handled by the ruleset, masked to what the running kernel supports. */
static uint64_t handled_fs(int abi) {
  uint64_t mask = ACCESS_ALL_FS;
  if (abi >= 2) mask |= LANDLOCK_ACCESS_FS_REFER;
  if (abi >= 3) mask |= LANDLOCK_ACCESS_FS_TRUNCATE;
  return mask;
}

/* Reading and executing a system path. */
static int allow_path(int ruleset_fd, const char *path, uint64_t access) {
  int fd = open(path, O_PATH | O_CLOEXEC);
  if (fd < 0) {
    if (errno == ENOENT) return 0; /* optional path */
    fprintf(stderr, "landlock-confine: open %s: %s\n", path, strerror(errno));
    return -1;
  }
  struct landlock_path_beneath_attr rule;
  memset(&rule, 0, sizeof(rule));
  rule.allowed_access = access;
  rule.parent_fd = fd;
  int rc = landlock_add_rule(ruleset_fd, LANDLOCK_RULE_PATH_BENEATH, &rule, 0);
  if (rc != 0) {
    fprintf(stderr, "landlock-confine: add %s: %s\n", path, strerror(errno));
  }
  close(fd);
  return rc;
}

static int allow_port(int ruleset_fd, uint64_t port, uint64_t access) {
  struct net_port_attr rule;
  rule.allowed_access = access;
  rule.port = port;
  return landlock_add_rule(ruleset_fd, LANDLOCK_RULE_NET_PORT, &rule, 0);
}

static int apply_affinity(int cores) {
  cpu_set_t available;
  CPU_ZERO(&available);
  if (sched_getaffinity(0, sizeof(available), &available) != 0) return -1;
  int total = CPU_COUNT(&available);
  if (total <= 0) return -1;
  int keep = cores > 0 && cores < total ? cores : total;
  cpu_set_t chosen;
  CPU_ZERO(&chosen);
  int taken = 0;
  for (int cpu = 0; cpu < CPU_SETSIZE && taken < keep; cpu++) {
    if (CPU_ISSET(cpu, &available)) {
      CPU_SET(cpu, &chosen);
      taken++;
    }
  }
  return sched_setaffinity(0, sizeof(chosen), &chosen);
}

/* Read a small single-value cgroup file, or NULL when it does not exist. */
static void cgroup_value(const char *path, char *out, size_t size) {
  size_t used = 0;
  out[0] = '\0';
  int fd = open(path, O_RDONLY | O_CLOEXEC);
  if (fd < 0) return;
  ssize_t got = read(fd, out, size - 1);
  close(fd);
  if (got <= 0) {
    out[0] = '\0';
    return;
  }
  out[got] = '\0';
  used = strcspn(out, "\r\n");
  out[used] = '\0';
}

static void status_value(const char *key, char *out, size_t size) {
  out[0] = '\0';
  FILE *file = fopen("/proc/self/status", "r");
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

static void json_escape(const char *in, char *out, size_t size) {
  size_t j = 0;
  for (size_t i = 0; in[i] != '\0' && j + 1 < size; i++) {
    unsigned char c = (unsigned char)in[i];
    if (c == '"' || c == '\\') {
      if (j + 2 >= size) break;
      out[j++] = '\\';
      out[j++] = (char)c;
    } else if (c < 0x20) {
      if (j + 6 >= size) break;
      j += (size_t)snprintf(out + j, size - j, "\\u%04x", c);
    } else {
      out[j++] = (char)c;
    }
  }
  out[j] = '\0';
}

static int write_facts(const char *path, int abi, int cores, int port) {
  char cgroup[512], memory_max[64], pids_max[64], cpu_max[64], cpus_allowed[256];
  char seccomp[32], seccomp_filters[32];
  status_value("Cpus_allowed_list:", cpus_allowed, sizeof(cpus_allowed));
  status_value("Seccomp:", seccomp, sizeof(seccomp));
  status_value("Seccomp_filters:", seccomp_filters, sizeof(seccomp_filters));

  cgroup[0] = '\0';
  FILE *file = fopen("/proc/self/cgroup", "r");
  if (file) {
    char line[512];
    while (fgets(line, sizeof(line), file)) {
      if (!strncmp(line, "0::", 3)) {
        char *value = line + 3;
        value[strcspn(value, "\r\n")] = '\0';
        snprintf(cgroup, sizeof(cgroup), "%s", value);
        break;
      }
    }
    fclose(file);
  }
  char resolved[768];
  snprintf(resolved, sizeof(resolved), "/sys/fs/cgroup%s", cgroup);
  char path_buf[1024];
  snprintf(path_buf, sizeof(path_buf), "%s/memory.max", resolved);
  cgroup_value(path_buf, memory_max, sizeof(memory_max));
  snprintf(path_buf, sizeof(path_buf), "%s/pids.max", resolved);
  cgroup_value(path_buf, pids_max, sizeof(pids_max));
  snprintf(path_buf, sizeof(path_buf), "%s/cpu.max", resolved);
  cgroup_value(path_buf, cpu_max, sizeof(cpu_max));

  char escaped[768];
  json_escape(cgroup, escaped, sizeof(escaped));
  char report[2048];
  int length = snprintf(
      report, sizeof(report),
      "{\n"
      "  \"uid\": %d,\n"
      "  \"gid\": %d,\n"
      "  \"landlockAbi\": %d,\n"
      "  \"landlockEnforced\": %s,\n"
      "  \"cpuCores\": %d,\n"
      "  \"apiPort\": %d,\n"
      "  \"cpusAllowed\": \"%s\",\n"
      "  \"cgroup\": \"%s\",\n"
      "  \"memoryMax\": \"%s\",\n"
      "  \"pidsMax\": \"%s\",\n"
      "  \"cpuMax\": \"%s\",\n"
      "  \"seccomp\": \"%s\",\n"
      "  \"seccompFilters\": \"%s\"\n"
      "}\n",
      getuid(), getgid(), abi, abi >= 1 ? "true" : "false", cores, port,
      cpus_allowed, escaped, memory_max, pids_max, cpu_max, seccomp,
      seccomp_filters);

  /* Write through a temporary file and rename, so a reader never observes a
   * partially written report even when several confined processes start in
   * parallel. Both paths are inside the writable home. */
  char temporary[512];
  snprintf(temporary, sizeof(temporary), "%s.tmp.%d", path, (int)getpid());
  int fd = open(temporary, O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC, 0600);
  if (fd < 0) {
    fprintf(stderr, "landlock-confine: write %s: %s\n", temporary,
            strerror(errno));
    return -1;
  }
  ssize_t written = write(fd, report, (size_t)length);
  close(fd);
  if (written != length) return -1;
  if (rename(temporary, path) != 0) {
    fprintf(stderr, "landlock-confine: rename %s: %s\n", path, strerror(errno));
    unlink(temporary);
    return -1;
  }
  return 0;
}

int main(int argc, char **argv) {
  int cores = 1;
  int api_port = 0;
  const char *facts = "/home/hermes/runtime-facts.json";
  const char *env_facts = getenv("RESEARCHFLOW_RUNTIME_FACTS");
  const char *env_cores = getenv("RESEARCHFLOW_CPU_CORES");
  if (env_facts && env_facts[0] != '\0') facts = env_facts;
  const char *env_port = getenv("API_SERVER_PORT");
  if (env_cores && atoi(env_cores) > 0) cores = atoi(env_cores);
  if (env_port) api_port = atoi(env_port);

  int index = 1;
  while (index < argc && !strcmp(argv[index], "--")) index++;
  if (index >= argc) {
    fprintf(stderr, "usage: landlock-confine [--] command [args...]\n");
    return 2;
  }

  /* 1. CPU ceiling. Enforced before any untrusted code runs. */
  if (apply_affinity(cores) != 0) {
    fprintf(stderr, "landlock-confine: sched_setaffinity: %s\n", strerror(errno));
    return 1;
  }

  /* 2. Landlock. Requires no_new_privs, which capsdrop already set; set it
   * again so the helper is safe to run standalone. */
  if (prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) != 0)
    ERR_EXIT("PR_SET_NO_NEW_PRIVS failed");

  int abi = abi_version();
  if (abi < 1) ERR_EXIT("Landlock is not available on this kernel");

  struct landlock_ruleset_attr ruleset;
  memset(&ruleset, 0, sizeof(ruleset));
  ruleset.handled_access_fs = handled_fs(abi);
  /* Struct grew over ABI versions; only pass the fields the kernel knows. */
  size_t ruleset_size = abi >= 6 ? 24 : abi >= 4 ? 16 : 8;
  if (abi >= 4) {
    ruleset.handled_access_net =
        LANDLOCK_ACCESS_NET_BIND_TCP | LANDLOCK_ACCESS_NET_CONNECT_TCP;
  }
  if (abi >= 6) {
    ruleset.scoped =
        LANDLOCK_SCOPE_ABSTRACT_UNIX_SOCKET | LANDLOCK_SCOPE_SIGNAL;
  }

  int ruleset_fd = landlock_create_ruleset(&ruleset, ruleset_size, 0);
  if (ruleset_fd < 0) ERR_EXIT("landlock_create_ruleset failed");

  /* Read + execute: the immutable system trees. Nothing here is writable, and
   * only these trees may be executed. */
  const uint64_t rx = LANDLOCK_ACCESS_FS_READ_FILE |
                      LANDLOCK_ACCESS_FS_READ_DIR |
                      LANDLOCK_ACCESS_FS_EXECUTE;
  const uint64_t read_only =
      LANDLOCK_ACCESS_FS_READ_FILE | LANDLOCK_ACCESS_FS_READ_DIR;
  const uint64_t read_write = handled_fs(abi) & ~LANDLOCK_ACCESS_FS_EXECUTE;

  if (allow_path(ruleset_fd, "/usr", rx) != 0) return 1;
  if (allow_path(ruleset_fd, "/bin", rx) != 0) return 1;
  if (allow_path(ruleset_fd, "/lib", rx) != 0) return 1;
  if (allow_path(ruleset_fd, "/lib64", rx) != 0) return 1;
  if (allow_path(ruleset_fd, "/opt", rx) != 0) return 1;
  if (allow_path(ruleset_fd, "/etc", read_only) != 0) return 1;
  if (allow_path(ruleset_fd, "/proc", read_only) != 0) return 1;
  if (allow_path(ruleset_fd, "/sys", read_only) != 0) return 1;
  if (allow_path(ruleset_fd, "/dev", read_only) != 0) return 1;

  /* Writable state: the per-user home, the private tmpfs, the socket dir. */
  if (allow_path(ruleset_fd, "/home/hermes", read_write) != 0) return 1;
  if (allow_path(ruleset_fd, "/tmp", read_write) != 0) return 1;
  if (allow_path(ruleset_fd, "/run/rf", read_write) != 0) return 1;

  /* Character devices Hermes legitimately uses. */
  const uint64_t dev_rw =
      LANDLOCK_ACCESS_FS_READ_FILE | LANDLOCK_ACCESS_FS_WRITE_FILE;
  const char *devices[] = {"/dev/null", "/dev/zero", "/dev/full",
                           "/dev/random", "/dev/urandom", "/dev/tty"};
  for (size_t i = 0; i < sizeof(devices) / sizeof(devices[0]); i++) {
    if (allow_path(ruleset_fd, devices[i], dev_rw) != 0) return 1;
  }

  /* TCP: only the loopback helper port and the sandbox API port. Every other
   * port (Ollama 11434, PostgreSQL 5432, HTTPS 443, ...) is denied by the LSM
   * even if a listener exists in the same network namespace. */
  if (abi >= 4) {
    /* A rule for port 0 permits bind(0) only, i.e. the kernel assigning an
     * ephemeral port. It does not permit binding a specific non-allowlisted
     * port, so a compromised process still cannot occupy Ollama, PostgreSQL
     * or any other service port. Hermes' internal main listener uses bind(0)
     * when its optional Webapp UI is off. */
    if (allow_port(ruleset_fd, 0, LANDLOCK_ACCESS_NET_BIND_TCP) != 0) return 1;
    if (allow_port(ruleset_fd, 3000,
                   LANDLOCK_ACCESS_NET_BIND_TCP |
                       LANDLOCK_ACCESS_NET_CONNECT_TCP) != 0) {
      return 1;
    }
    if (api_port > 0) {
      if (allow_port(ruleset_fd, (uint64_t)api_port,
                     LANDLOCK_ACCESS_NET_BIND_TCP |
                         LANDLOCK_ACCESS_NET_CONNECT_TCP) != 0) {
        return 1;
      }
    }
  }

  if (landlock_restrict_self(ruleset_fd, 0) != 0)
    ERR_EXIT("landlock_restrict_self failed");
  close(ruleset_fd);

  /* 3. Self-attestation for the host driver. Written after the restriction is
   * active, from inside the confined domain. */
  if (write_facts(facts, abi, cores, api_port) != 0) return 1;

  /* 4. Exec the target. The domain and the affinity mask are inherited. */
  execvp(argv[index], &argv[index]);
  fprintf(stderr, "landlock-confine: exec %s: %s\n", argv[index],
          strerror(errno));
  return 127;
}
