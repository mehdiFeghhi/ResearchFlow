/*
 * Drop every Linux capability and privilege, then exec a command.
 *
 * Used by the sandbox entrypoint after the one-time loopback setup. It sets
 * no_new_privs, drops the capability bounding set and clears the effective,
 * permitted, inheritable and ambient sets. The exec'd process (Hermes or a
 * socket bridge) therefore starts with CapEff: 0 and cannot regain privileges.
 */
#define _GNU_SOURCE
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>
#include <errno.h>
#include <sys/prctl.h>
#include <sys/syscall.h>
#include <linux/capability.h>

int main(int argc, char **argv) {
  if (argc < 2) {
    fprintf(stderr, "usage: capsdrop command [args...]\n");
    return 2;
  }
  if (prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) != 0) {
    perror("PR_SET_NO_NEW_PRIVS");
    return 1;
  }
  /* Requires CAP_SETPCAP, granted only for this setup step. */
  for (int cap = 0; cap <= 63; cap++) {
    (void)prctl(PR_CAPBSET_DROP, cap, 0, 0, 0);
  }
  struct __user_cap_header_struct header = {_LINUX_CAPABILITY_VERSION_3, 0};
  struct __user_cap_data_struct data[2] = {{0}};
  if (syscall(SYS_capset, &header, data) != 0) {
    perror("capset");
    return 1;
  }
  execvp(argv[1], &argv[1]);
  perror("execvp");
  return 127;
}
