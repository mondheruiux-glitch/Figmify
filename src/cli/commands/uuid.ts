export function uuid(): void {
  process.stdout.write(crypto.randomUUID() + '\n');
}
