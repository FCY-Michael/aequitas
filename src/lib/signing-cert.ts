import "server-only";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import forge from "node-forge";

/**
 * demo 用的自簽憑證：第一次定稿時自動產生，存在 data/keys/。
 * 正式上線要換成台灣憑證機構簽發的憑證，Adobe 才會顯示「簽署者已驗證」。
 */
const KEY_DIR = path.join(process.cwd(), "data", "keys");
const P12_PATH = path.join(KEY_DIR, "aequitas-demo.p12");
const CERT_PATH = path.join(KEY_DIR, "aequitas-demo.cert.pem");

export const CERT_PASSPHRASE = process.env.AEQUITAS_CERT_PASSPHRASE || "aequitas-demo";

function createSelfSigned() {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = `01${forge.util.bytesToHex(forge.random.getBytesSync(8))}`;
  cert.validity.notBefore = new Date();
  cert.validity.notAfter = new Date();
  cert.validity.notAfter.setFullYear(cert.validity.notBefore.getFullYear() + 5);
  const attrs = [
    { name: "commonName", value: "Aequitas Demo Signer" },
    { name: "organizationName", value: "Aequitas (demo)" },
    { name: "countryName", value: "TW" },
  ];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.setExtensions([
    { name: "basicConstraints", cA: false },
    { name: "keyUsage", digitalSignature: true, nonRepudiation: true },
  ]);
  cert.sign(keys.privateKey, forge.md.sha256.create());

  const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], CERT_PASSPHRASE, { algorithm: "3des" });
  return {
    p12: Buffer.from(forge.asn1.toDer(p12).getBytes(), "binary"),
    certPem: forge.pki.certificateToPem(cert),
  };
}

/** 讀取簽章用的 .p12；沒有就產生一組。 */
export async function getSigningP12(): Promise<Buffer> {
  try {
    return await readFile(P12_PATH);
  } catch {
    const { p12, certPem } = createSelfSigned();
    await mkdir(KEY_DIR, { recursive: true });
    await writeFile(P12_PATH, p12);
    await writeFile(CERT_PATH, certPem, "utf8");
    return p12;
  }
}

/** 驗證回簽文件時，用這張憑證確認簽章是我們簽的。 */
export async function getSigningCertPem(): Promise<string> {
  await getSigningP12();
  return readFile(CERT_PATH, "utf8");
}
