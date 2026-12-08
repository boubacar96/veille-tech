"""Generate the VAPID key pair for notifications: python -m veille.keys"""
import base64

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def generate() -> tuple[str, str]:
    key = ec.generate_private_key(ec.SECP256R1())
    private = key.private_numbers().private_value.to_bytes(32, "big")
    public = key.public_key().public_bytes(serialization.Encoding.X962,
                                           serialization.PublicFormat.UncompressedPoint)
    return _b64(private), _b64(public)


if __name__ == "__main__":
    private, public = generate()
    print("Secret VAPID_PRIVATE_KEY (ne le montre à personne) :")
    print(private)
    print("\nVariable VAPID_PUBLIC_KEY (publique) :")
    print(public)
