"""Inline the images into one file you can open anywhere: python3 design-lab/build.py"""
import base64, pathlib, re
here = pathlib.Path(__file__).parent
html = (here / "src/lab.html").read_text()
def data(m):
    f = next((here / "src").glob(m.group(1) + ".*"))
    return f"data:image/{'png' if f.suffix == '.png' else 'jpeg'};base64," + base64.b64encode(f.read_bytes()).decode()
out = here / "ssc-nieuwe-look.html"
out.write_text(re.sub(r"%%([\w-]+)%%", data, html))
print(out, out.stat().st_size // 1024, "KB")
