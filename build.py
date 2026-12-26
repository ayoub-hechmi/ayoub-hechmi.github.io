"""Rebuild js/bundle.js (and assets/offline.js) after editing anything in src/ or assets/.

    python build.py <folder that contains node_modules with three@0.170.0 and esbuild>
"""
import base64, os, subprocess, sys

here = os.path.dirname(os.path.abspath(__file__))
modules = os.path.join(os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else here), "node_modules")
esbuild = os.path.join(modules, ".bin", "esbuild.cmd" if os.name == "nt" else "esbuild")
subprocess.check_call([esbuild, os.path.join(here, "src", "main.js"), "--bundle", "--format=iife", "--minify",
                       "--target=es2022", "--outfile=" + os.path.join(here, "js", "bundle.js")],
                      env=dict(os.environ, NODE_PATH=modules), shell=os.name == "nt")

# Files that scripts have to read; a page opened from disk cannot fetch them.
ASSETS = {"assets/models/copter.glb": "model/gltf-binary", "assets/models/hall.glb": "model/gltf-binary",
          "assets/img/sky.jpg": "image/jpeg"}
with open(os.path.join(here, "assets", "offline.js"), "w") as out:
    out.write("window.PORTFOLIO_OFFLINE={\n")
    for path, mime in ASSETS.items():
        with open(os.path.join(here, path), "rb") as f:
            out.write('"%s":"data:%s;base64,%s",\n' % (path, mime, base64.b64encode(f.read()).decode()))
    out.write("};\n")
print("built")
