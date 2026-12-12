#!/usr/bin/env python3
"""Generate a CycloneDX SBOM for the ResearchFlow Hermes OCI image.

The SBOM is derived from the verified build inputs, not from a registry:
the pinned Hermes commit, the locked Python environment inventory, the plugin
version and the immutable image manifest digest.
"""
from __future__ import annotations

import argparse
import datetime
import json
import pathlib
import uuid


def parse_dependencies(path: pathlib.Path) -> list[tuple[str, str]]:
    packages: list[tuple[str, str]] = []
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "==" not in line:
            continue
        name, version = line.split("==", 1)
        packages.append((name.strip(), version.strip()))
    return sorted(set(packages))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dependencies", type=pathlib.Path, required=True)
    parser.add_argument("--meta", type=pathlib.Path, required=True)
    parser.add_argument("--packages", type=pathlib.Path)
    parser.add_argument("--out", type=pathlib.Path, required=True)
    args = parser.parse_args()

    meta = json.loads(args.meta.read_text())
    digest = meta["manifest_digest"].split(":", 1)[1]
    packages = parse_dependencies(args.dependencies)

    components = []
    for name, version in packages:
        components.append(
            {
                "type": "library",
                "name": name,
                "version": version,
                "purl": f"pkg:pypi/{name.replace('_', '-')}@{version}",
            }
        )
    components.append(
        {
            "type": "application",
            "name": "hermes-agent",
            "version": "1.0.0",
            "purl": "pkg:github/NousResearch/hermes-agent@2e0157dd930767521e3f9ed1a7f61a7b59a0576d",
            "properties": [
                {"name": "hermes.tag", "value": meta["hermes"]["tag"]},
                {"name": "hermes.commit", "value": meta["hermes"]["commit"]},
            ],
        }
    )
    components.append(
        {
            "type": "library",
            "name": "researchflow-hermes-plugin",
            "version": meta["plugin_version"],
        }
    )
    components.append(
        {"type": "platform", "name": "python", "version": meta["python_version"]}
    )
    if args.packages and args.packages.exists():
        for entry in json.loads(args.packages.read_text()):
            name = entry.get("name", "")
            version = entry.get("version", "")
            if not name or not version:
                continue
            arch = entry.get("architecture") or "amd64"
            components.append(
                {
                    "type": "operating-system",
                    "name": name,
                    "version": version,
                    "purl": f"pkg:deb/ubuntu/{name}@{version}?arch={arch}&distro=ubuntu-22.04",
                }
            )

    bom = {
        "bomFormat": "CycloneDX",
        "specVersion": "1.5",
        "serialNumber": f"urn:uuid:{uuid.uuid5(uuid.NAMESPACE_URL, digest)}",
        "version": 1,
        "metadata": {
            "timestamp": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "tools": [{"vendor": "ResearchFlow", "name": "build-oci-image", "version": "1.0"}],
            "component": {
                "type": "container",
                "name": meta["image"].split(":")[0],
                "version": meta["tag"],
                "hashes": [{"alg": "SHA-256", "content": digest}],
                "properties": [
                    {"name": "image.layer.digest", "value": meta["layer_digest"]},
                    {"name": "image.layer.size", "value": str(meta["layer_size"])},
                    {"name": "hermes.commit", "value": meta["hermes"]["commit"]},
                    {"name": "plugin.version", "value": meta["plugin_version"]},
                    {"name": "sandbox.uid", "value": str(meta["sandbox_uid"])},
                ],
            },
        },
        "components": components,
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(bom, indent=2) + "\n")
    print(f"wrote {args.out} ({len(components)} components, image {meta['manifest_digest']})")


if __name__ == "__main__":
    main()
