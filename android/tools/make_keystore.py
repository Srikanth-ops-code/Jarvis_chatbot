"""
Creates the signing key for the JARVIS Android app.

Android only installs an update over the old app if both are signed with the same key.
This script builds the key from a secret phrase (the GitHub secret JARVIS_SIGNING_SEED),
so every build gets the same key without the key file ever being stored in the repository.

  JARVIS_SIGNING_SEED="your secret phrase" python make_keystore.py out.p12
"""
import hashlib, os, sys, datetime, secrets

from cryptography import x509
from cryptography.x509.oid import NameOID
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives.serialization import pkcs12

PASSWORD = b"jarvis-android"   # protects the file inside the build only; the secret is the seed


class Stream:
    """Deterministic random bytes from the seed (SHA-256 in counter mode)."""
    def __init__(self, seed: bytes):
        self.key, self.n = hashlib.sha256(b"jarvis-signing|" + seed).digest(), 0

    def bits(self, k):
        out = b""
        while len(out) * 8 < k:
            self.n += 1
            out += hashlib.sha256(self.key + self.n.to_bytes(8, "big")).digest()
        return int.from_bytes(out, "big") >> (len(out) * 8 - k)


SMALL_PRIMES = [p for p in range(3, 2000) if all(p % d for d in range(2, int(p ** 0.5) + 1))]


def is_prime(n, rnd):
    if any(n % p == 0 for p in SMALL_PRIMES):
        return n in SMALL_PRIMES
    d, s = n - 1, 0
    while d % 2 == 0:
        d //= 2
        s += 1
    for _ in range(40):
        a = 2 + rnd.bits(n.bit_length() - 1) % (n - 3)
        x = pow(a, d, n)
        if x in (1, n - 1):
            continue
        for _ in range(s - 1):
            x = pow(x, 2, n)
            if x == n - 1:
                break
        else:
            return False
    return True


def prime(bits, rnd):
    while True:
        c = rnd.bits(bits) | (1 << (bits - 1)) | (1 << (bits - 2)) | 1
        if (c - 1) % 65537 and is_prime(c, rnd):
            return c


def build(seed: bytes):
    rnd = Stream(seed)
    p = prime(1024, rnd)
    q = prime(1024, rnd)
    while q == p:
        q = prime(1024, rnd)
    e, n = 65537, p * q
    d = pow(e, -1, (p - 1) * (q - 1))
    key = rsa.RSAPrivateNumbers(p, q, d, d % (p - 1), d % (q - 1), pow(q, -1, p),
                                rsa.RSAPublicNumbers(e, n)).private_key()
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "VEDIT JARVIS"),
                      x509.NameAttribute(NameOID.ORGANIZATION_NAME, "VEDIT")])
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
            .serial_number(int.from_bytes(hashlib.sha256(b"serial|" + seed).digest()[:16], "big") >> 1)
            .not_valid_before(datetime.datetime(2026, 1, 1, tzinfo=datetime.timezone.utc))
            .not_valid_after(datetime.datetime(2061, 1, 1, tzinfo=datetime.timezone.utc))
            .sign(key, hashes.SHA256()))   # RSA PKCS#1 v1.5 signatures are deterministic
    return key, cert


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else "jarvis-signing.p12"
    seed = os.environ.get("JARVIS_SIGNING_SEED", "").strip()
    if not seed:
        print("::warning::JARVIS_SIGNING_SEED secret is not set - using a one-time key. "
              "Updates of this build will need the old app uninstalled first.")
        seed = secrets.token_hex(32)
    key, cert = build(seed.encode())
    data = pkcs12.serialize_key_and_certificates(
        b"jarvis", key, cert, None, serialization.BestAvailableEncryption(PASSWORD))
    with open(out, "wb") as f:
        f.write(data)
    print("Signing certificate SHA-256:", cert.fingerprint(hashes.SHA256()).hex(":").upper())


if __name__ == "__main__":
    main()
