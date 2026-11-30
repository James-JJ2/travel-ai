"""將 AI 查到的最新旅遊筆記或備選地點累計寫入 data/trips.json 並同步 trips-data.js。"""
import argparse
import json
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
JSON_PATH = ROOT / "data" / "trips.json"
JS_PATH = ROOT / "data" / "trips-data.js"


def main():
    parser = argparse.ArgumentParser(description="新增 AI 累計資料到旅遊資料庫")
    parser.add_argument("--trip-id", required=True, help="行程 ID，例如 phu-quoc-2026 或 bangkok-2027")
    parser.add_argument("--title", required=True, help="筆記標題")
    parser.add_argument("--content", required=True, help="筆記內容")
    parser.add_argument("--source", default="AI 查詢累計", help="資料來源")
    args = parser.parse_args()

    db = json.loads(JSON_PATH.read_text(encoding="utf-8"))
    trip = next((t for t in db["trips"] if t["id"] == args.trip_id), None)
    if not trip:
        raise SystemExit(f"找不到行程 ID: {args.trip_id}")

    trip.setdefault("aiNotes", []).insert(
        0,
        {
            "id": f"note-{date.today().isoformat()}-{len(trip['aiNotes'])+1}",
            "title": args.title,
            "date": date.today().isoformat(),
            "source": args.source,
            "content": args.content,
        },
    )

    formatted = json.dumps(db, ensure_ascii=False, indent=2)
    JSON_PATH.write_text(formatted + "\n", encoding="utf-8")
    JS_PATH.write_text(f"window.TRAVEL_AI_DEFAULT_DATA = {formatted};\n", encoding="utf-8")
    print(f"已成功累計筆記至 {args.trip_id}！")


if __name__ == "__main__":
    main()
