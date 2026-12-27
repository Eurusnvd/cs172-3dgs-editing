"""Create the double-click offline distribution from a public website checkout."""
import argparse
import base64
import gzip
import json
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED

ROOT = Path(__file__).resolve().parents[1]
NAME = "Beyond-the-First-View"
TEXT = [
    "index.html", "dorm-view.html", "experiments.html", "abstract.md", "README.md", "project.js",
    "project.css", "site.js", "room.js", "style.css", "orbit.js", "orbit-worker.js",
    "palette.css", "gallery.css", "gallery.js", "walkthrough.css", "walkthrough.js",
    "repair.html", "assets/repair/study.css", "assets/repair/compare.js",
    "assets/repair/measurements.js", "assets/repair/measurements.json",
    "assets/fonts/DM-Sans-OFL.txt", "assets/fonts/Instrument-Serif-OFL.txt",
    "dorm/demo.js", "dorm/renderer.js", "dorm/compose.js", "dorm/orbit-worker.js",
    "assets/room/room-data.js", "tools/dorm.cjs", "tools/test.cjs", "package.json",
    "tools/preview.cjs", "tools/START-HERE.txt",
]

def text(name):
    return (ROOT / name).read_text(encoding="utf-8-sig")

def build(out):
    info = {
        "report": json.loads(text("dorm/assets/report.json")),
        "room": json.loads(text("assets/room/orbit.json")),
        "scenes": json.loads(text("assets/scenes/manifest.json")),
        "workers": {
            "dorm": text("dorm/compose.js") + "\n" + text("dorm/orbit-worker.js"),
            "lab": text("orbit-worker.js"),
        }
    }
    binaries = {"dorm/assets/scene.bin": info["report"], "assets/room/orbit.bin": info["room"]}
    for key, data in info["scenes"].items():
        binaries["assets/scenes/" + key + ".bin"] = data
    info["paths"] = sorted(binaries)
    out.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(out, "w", compression=ZIP_DEFLATED, compresslevel=6) as archive:
        def add(path, data, method=ZIP_DEFLATED):
            archive.writestr(NAME + "/" + path, data, compress_type=method)

        for path in TEXT:
            content = text(path)
            if path.endswith(".html"):
                content = content.replace("</head>", '  <script src="offline.js"></script>\n</head>')
                content = content.replace('href="./', 'href="index.html')
                content = content.replace('id="offline-link"', 'id="offline-link" hidden')
            add("START-HERE.txt" if path.endswith("START-HERE.txt") else path, content)
        add("offline.js", text("tools/offline.js") + "\nObject.assign(window.localDemo, " +
            json.dumps(info, ensure_ascii=True, separators=(",", ":")) + ");\n")
        for path, data in binaries.items():
            raw = (ROOT / path).read_bytes()
            if len(raw) != data["bytes"] or len(gzip.decompress(raw)) != data["count"] * 20:
                raise ValueError("Size mismatch in " + path)
            add(path + ".js", b'window.localDemo.binary("' + base64.b64encode(raw) + b'");\n')
        for path in ("dorm/assets/report.json", "assets/room/orbit.json", "assets/scenes/manifest.json",
                     "assets/walkthrough/chair-coverage.json"):
            add(path, text(path))
        for name in ("brush-workshop.mp4", "from-brush-to-bloom.mp4",
                     "brush-workshop-540.mp4", "from-brush-to-bloom-540.mp4"):
            movie = "assets/walkthrough/" + name
            add(movie, (ROOT / movie).read_bytes(), ZIP_STORED)
        for folder in ("assets", "dorm/assets"):
            for file in sorted((ROOT / folder).rglob("*")):
                if file.suffix.lower() in {".jpg", ".webp", ".svg", ".png", ".woff2"} and file.is_file():
                    if file.is_symlink() or not file.resolve().is_relative_to(ROOT):
                        raise ValueError("Expected a local file in " + folder)
                    add(file.relative_to(ROOT).as_posix(), file.read_bytes(), ZIP_STORED)
    with ZipFile(out) as archive:
        bad = archive.testzip()
        if bad:
            raise ValueError("Invalid ZIP member " + bad)
    print(f"Built {out} ({out.stat().st_size / 1e6:.1f} MB)")

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT / "dist" / (NAME + ".zip"))
    build(parser.parse_args().out)
