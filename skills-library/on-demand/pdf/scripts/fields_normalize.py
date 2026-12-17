"""Accept both field-JSON shapes used by the pdf skill.

1. Annotation schema: {"form_fields": [{page_number, description, entry_bounding_box, ...}]}
2. Extracted schema:  [{field_id, page, rect, ...}]  (output of extract_form_field_info.py)
"""


def normalize_fields(data):
    if isinstance(data, dict) and isinstance(data.get("form_fields"), list):
        return data["form_fields"]
    if not isinstance(data, list):
        return []
    out = []
    for f in data:
        if not isinstance(f, dict):
            continue
        if "entry_bounding_box" in f or "label_bounding_box" in f:
            out.append(f)
            continue
        rect = f.get("rect")
        if not rect:
            continue
        item = {
            "page_number": f.get("page", f.get("page_number", 1)),
            "description": f.get("field_id") or f.get("description", ""),
            "entry_bounding_box": rect,
        }
        if f.get("label_bounding_box"):
            item["label_bounding_box"] = f["label_bounding_box"]
        if f.get("entry_text"):
            item["entry_text"] = f["entry_text"]
        out.append(item)
    return out
