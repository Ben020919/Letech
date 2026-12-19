"""Generate local deployment secrets without printing them or replacing an existing file."""

import os
import secrets
from base64 import urlsafe_b64encode
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat


def generate():
    private = ec.generate_private_key(ec.SECP256R1())
    public = private.public_key().public_bytes(
        Encoding.X962, PublicFormat.UncompressedPoint
    )

    def encode(raw):
        return urlsafe_b64encode(raw).decode().rstrip("=")

    return dict(
        MISSION_SETUP_KEY=secrets.token_urlsafe(32),
        MISSION_CRON_KEY=secrets.token_urlsafe(32),
        MISSION_VAPID_PRIVATE=encode(
            private.private_numbers().private_value.to_bytes(32, "big")
        ),
        MISSION_VAPID_PUBLIC=encode(public),
    )


if __name__ == "__main__":
    with open(
        "mission.env", "x", opener=lambda path, flags: os.open(path, flags, 0o600)
    ) as out:
        for k, v in generate().items():
            print(k + "=" + v, file=out)
    print("Created mission.env. Keep private, do not commit.")
