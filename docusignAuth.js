// Docusign JWT Grant auth, implemented with Web Crypto (no Node "crypto" needed,
// so it runs on the Cloudflare Workers runtime as-is).

function base64url(bytes) {
  let binary = "";
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) binary += String.fromCharCode(arr[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64urlFromString(str) {
  return base64url(new TextEncoder().encode(str));
}

// Converts a PEM (PKCS#8, "-----BEGIN PRIVATE KEY-----") string into an ArrayBuffer.
function pemToArrayBuffer(pem) {
  const clean = pem
    .replace(/-----BEGIN PRIVATE KEY-----/, "")
    .replace(/-----END PRIVATE KEY-----/, "")
    .replace(/\s+/g, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

async function importPrivateKey(pem) {
  const keyData = pemToArrayBuffer(pem);
  return crypto.subtle.importKey(
    "pkcs8",
    keyData,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
}

// Docusign requires the key to be uploaded in PKCS#8 form ("-----BEGIN PRIVATE KEY-----").
// If the key was generated as PKCS#1 ("-----BEGIN RSA PRIVATE KEY-----"), convert it first:
//   openssl pkcs8 -topk8 -inform PEM -outform PEM -in rsa_private.pem -out pkcs8_private.pem -nocrypt

async function buildJwtAssertion(env) {
  const header = { alg: "RS256", typ: "JWT" };
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    iss: env.DS_INTEGRATION_KEY,
    sub: env.DS_USER_ID,
    aud: env.DS_AUTH_SERVER, // e.g. account-d.docusign.com (demo) or account.docusign.com (prod)
    iat: now,
    exp: now + 3600,
    scope: env.DS_SCOPES || "signature impersonation"
  };

  const signingInput = `${base64urlFromString(JSON.stringify(header))}.${base64urlFromString(JSON.stringify(payload))}`;
  const key = await importPrivateKey(env.DS_PRIVATE_KEY);
  const signature = await crypto.subtle.sign(
    { name: "RSASSA-PKCS1-v1_5" },
    key,
    new TextEncoder().encode(signingInput)
  );

  return `${signingInput}.${base64url(signature)}`;
}

// Exchanges the JWT assertion for a Docusign access token.
async function getAccessToken(env) {
  const assertion = await buildJwtAssertion(env);

  const resp = await fetch(`https://${env.DS_AUTH_SERVER}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion
    })
  });

  const data = await resp.json();

  if (!resp.ok) {
    // Docusign returns consent_required if the integration key has not yet been
    // granted consent for this user - surface that clearly rather than a generic 401.
    const detail = data.error === "consent_required"
      ? "consent_required - open the JWT consent URL once for this Integration Key / user, then retry."
      : JSON.stringify(data);
    throw new Error(`Docusign token exchange failed: ${detail}`);
  }

  return data.access_token;
}

export { getAccessToken };
