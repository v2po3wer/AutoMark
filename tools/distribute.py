"""Package AutoMark Community from a clean build directory."""

import argparse
import hashlib
import json
import os
import subprocess
from pathlib import Path, PureWindowsPath
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)
release = Path("release")
tmp = Path(".tmp")
tmp.mkdir(exist_ok=True)
version = json.loads(Path("package.json").read_text("utf-8"))["version"]
program = release / "Windows" / "AutoMark"



def files_in(folder):
    for path in sorted(folder.rglob("*")):
        if path.is_file() and not path.is_symlink() and "__pycache__" not in path.parts:
            yield path.relative_to(folder), path


def program_files():
    for path, data in files_in(program):
        if path.name.startswith(".") or path.parts[0] in ("debug.log", "chrome_debug.log"):
            continue
        yield path, data
    for name in ["README.pdf", "README.html"]:
        yield Path(name), release / name


def source_files():
    for folder in ("src", "tests", "tools", "docs", "desktop", "public/handwriting"):
        for path, data in files_in(Path(folder)):
            if data.suffix.lower() in (".log", ".tmp", ".pyc", ".bak"):
                continue
            if any(part.startswith(".") or part == "node_modules" for part in path.parts):
                raise RuntimeError(f"Unexpected private or generated file: {folder}/{path}")
            if data.suffix.lower() in {
                ".pt", ".pth", ".npy", ".npz", ".safetensors", ".partial", ".parquet",
                ".jsonl", ".pem", ".key", ".pfx", ".p12", ".env", ".db", ".sqlite",
            }:
                raise RuntimeError(f"Unexpected source asset: {folder}/{path}")
            # Publish the training procedure and the named inference assets only.
            if folder == "tools" and path.parts[0] == "training":
                if path.suffix != ".py" and path.name not in {"README.md", "requirements.txt"}:
                    raise RuntimeError(f"Unexpected training asset {path}. Keep all working data in .tmp.")
            if folder == "public/handwriting" and path.as_posix() not in {
                "names.onnx", "large-names.onnx", "checksums.json", "vocabulary.json",
                "decoder_model_merged_quantized.onnx", "encoder_model_quantized.onnx",
            }:
                raise RuntimeError(f"Unexpected recognition asset {path}")
            yield Path(folder) / path, data
    for name in [
        "package.json",
        "package-lock.json",
        "index.html",
        "tsconfig.json",
        "vite.config.ts",
        "README.md",
        "LICENSE",
        ".gitignore",
        "public/icon.svg",
        "THIRD-PARTY-NOTICES.txt",
    ]:
        yield Path(name), Path(name)


def archive(name, base, entries):
    target = release / name
    names = set()
    with ZipFile(target, mode="w", compression=ZIP_DEFLATED, compresslevel=6) as z:
        for path, data in entries:
            assert data.is_file() and not data.is_symlink(), data
            entry = (Path(base) / path).as_posix()
            assert entry.lower() not in names and ".." not in path.parts and not path.is_absolute()
            assert len(entry) < 169 and not any(c in entry for c in '<>:"|?*')
            names.add(entry.lower())
            z.write(data, entry)
    with ZipFile(target) as z:
        assert len(z.infolist()) == len(names)
        bad = z.testzip()
        if bad:
            raise RuntimeError(f"Bad ZIP entry {bad}")
    print(
        f"{name}   {len(names)} files   {target.stat().st_size / 1048576:.1f} MiB   verified",
        flush=True,
    )
    return target


def installer(items):
    # Produce a precise install/uninstall manifest. Never use RMDir /r or Delete *.
    add, remove, folders = [], [], set()
    total = 0
    for path, data in items:
        assert data.is_file() and not data.is_symlink(), data
        assert ".." not in path.parts and not path.is_absolute()
        assert not any(c in str(data) for c in '"$\r\n*?')
        rel = PureWindowsPath(path)
        location = "" if str(rel.parent) == "." else "\\" + str(rel.parent)
        add.append('SetOutPath "$INSTDIR' + location + '"')
        add.append('File "..\\' + str(PureWindowsPath(data)) + '"')
        remove.append('Delete "$INSTDIR\\' + str(rel) + '"')
        folders.update(str(p) for p in rel.parents if str(p) != ".")
        total += data.stat().st_size
    for folder in sorted(folders, key=lambda x: (-len(x), x)):
        remove.append('RMDir "$INSTDIR\\' + folder + '"')
    (tmp / "version.nsh").write_text(
        f'!define VERSION "{version}"\n!define KILOBYTES {total // 1024}\n', "utf-8"
    )
    (tmp / "install.nsh").write_text("\n".join(add) + "\n", "utf-8")
    (tmp / "uninstall.nsh").write_text("\n".join(remove) + "\n", "utf-8")
    subprocess.run([os.environ.get("MAKENSIS", "makensis"), "-V3", "tools/windows.nsi"], check=True)
    target = release / "AutoMark-Community-Setup-x64.exe"
    with target.open("rb") as exe:
        assert exe.read(2) == b"MZ"
        exe.seek(60)
        pe = int.from_bytes(exe.read(4), "little")
        exe.seek(pe)
        assert exe.read(6) == b"PE\0\0\x64\x86"
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--installer", action="store_true", help="Also build a per-user installer")
    parser.add_argument("--only", choices=["installer", "portable", "source"])
    args = parser.parse_args()
    release.mkdir(exist_ok=True)
    output = []
    if args.only in (None, "source"):
        output.append(archive("AutoMark-Community-Source.zip", "AutoMark-Community", source_files()))
    if args.only in (None, "portable"):
        assert (program / "AutoMark.exe").stat().st_size > 100_000_000
        assert (program / "resources/app.asar").is_file()
        output.append(archive("AutoMark-Community-Windows-x64.zip", "AutoMark Community", program_files()))
    if args.installer or args.only == "installer":
        output.append(installer(program_files()))
    if args.only is None:
        checksums = []
        for path in output:
            with path.open("rb") as f:
                checksums.append(hashlib.file_digest(f, "sha256").hexdigest() + "  " + path.name)
        (release / "SHA256SUMS.txt").write_text("\n".join(checksums) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
