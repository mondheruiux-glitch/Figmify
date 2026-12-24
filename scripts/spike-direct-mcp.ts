// Task 5.5 direct-mode decision gate spike (read-only OAuth discovery + client registration check)
const res = await fetch('https://mcp.figma.com/.well-known/oauth-protected-resource');
console.log('protected-resource', res.status);
if (!res.ok) process.exit(0);
const pr = (await res.json()) as { authorization_servers?: string[] };
const authServer = pr.authorization_servers?.[0];
console.log('auth-server', authServer);
if (!authServer) process.exit(0);

const asUrl = new URL('/.well-known/oauth-authorization-server', authServer).href;
const asRes = await fetch(asUrl);
console.log('oauth-as', asRes.status);
if (!asRes.ok) process.exit(0);
const asMeta = (await asRes.json()) as {
  registration_endpoint?: string;
  grant_types_supported?: string[];
};
console.log('registration_endpoint', asMeta.registration_endpoint ?? 'none');
console.log('grant_types_supported', asMeta.grant_types_supported ?? []);
