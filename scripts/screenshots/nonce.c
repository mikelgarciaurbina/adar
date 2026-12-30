// a number that gives a commit an id with the prefix asked for (the guide's text names the id in its picture)
//   nonce <text before the number> <text after it> <7 hex digits>
// what comes before the number is hashed once, and only the number's digits change from one try to the next
#include <CommonCrypto/CommonDigest.h>
#include <pthread.h>
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#define THREADS 6
#define DIGITS 10
static CC_SHA1_CTX before; static char tail[4096]; static int rest, at; static unsigned int want; static volatile unsigned long long found;
static void *run(void *a) {
  unsigned long long from = (unsigned long long)(long)a * 1000000000ULL, n = from; char t[4096]; memcpy(t, tail, rest); unsigned char h[20];
  for (int i = DIGITS - 1; i >= 0; i--) { t[at + i] = '0' + n % 10; n /= 10; }
  for (n = from; !found && n < from + 1000000000ULL; n++) {
    CC_SHA1_CTX c = before; CC_SHA1_Update(&c, t, rest); CC_SHA1_Final(h, &c);
    if ((((unsigned)h[0] << 20) | (h[1] << 12) | (h[2] << 4) | (h[3] >> 4)) == want) { found = n + 1; break; }
    for (int i = at + DIGITS - 1; ++t[i] > '9'; i--) t[i] = '0';
  }
  return 0;
}
int main(int argc, char **v) {
  if (argc < 4) return 2;
  char head[64]; int pre = strlen(v[1]), post = strlen(v[2]), h = snprintf(head, sizeof head, "commit %d", pre + DIGITS + post) + 1, whole = (h + pre) / 64 * 64;
  char *all = malloc(h + pre + DIGITS + post); memcpy(all, head, h); memcpy(all + h, v[1], pre); memset(all + h + pre, '0', DIGITS); memcpy(all + h + pre + DIGITS, v[2], post);
  rest = h + pre + DIGITS + post - whole; at = h + pre - whole; if (rest > (int)sizeof tail) return 2; memcpy(tail, all + whole, rest);
  CC_SHA1_Init(&before); CC_SHA1_Update(&before, all, whole); want = strtoul(v[3], 0, 16);
  pthread_t t[THREADS]; for (long i = 0; i < THREADS; i++) pthread_create(t + i, 0, run, (void *)i); for (int i = 0; i < THREADS; i++) pthread_join(t[i], 0);
  if (!found) return 1; printf("%010llu\n", found - 1);
}
