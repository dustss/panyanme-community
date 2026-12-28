"""Re-run the demo prompts with local MobileSAM weights. No HTTP or database."""
import json
import os
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "vision_service"))
os.environ.update(VISION_MODEL_TYPE="vit_t", VISION_CLICK_PREPARE_WAIT_MS="60000",
                  VISION_PRELOAD_CLIP="0", VISION_PRELOAD_SAM="0")
from app import server
import torch

def replay():
    torch.set_num_threads(2)
    server._segmenter._device = "cpu"
    server.IMAGES_DIR = ROOT / "docs" / "assets"
    clicks = json.loads(Path(__file__).with_name("clicks.json").read_text())
    for route, spec in clicks.items():
        name = spec["image"]
        server._selected_masks[name] = []
        spec["holds"] = []
        for x, y in spec.pop("points"):
            result = server._click_handler(server.ClickRequest(name=name, x=x, y=y))
            if result["action"] != "added":
                raise RuntimeError(f"{route} ({x},{y}): {result['action']}")
            rle = server._encode_mask_rle(server._selected_masks[name][-1])
            print(route, (x, y), rle["bbox"], result["area"])
            spec["holds"].append({"x": x, "y": y, "rle": rle})
    dest = ROOT / "docs" / "holds.js"
    dest.write_text("// MobileSAM masks. Rebuild with examples/replay.py\nwindow.ROUTES = "
                    + json.dumps(clicks, separators=(",", ":")) + ";\n")

if __name__ == "__main__":
    replay()
