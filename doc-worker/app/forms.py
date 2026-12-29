"""Fields of the two facility-level reduction forms, NĐ 06/2022/NĐ-CP."""
from decimal import Decimal


def heading(payload):
    form = payload.get("form", {})
    source = payload["snapshot"]["input"]
    year = source["start"][:4]
    facility = source["facility"]
    kind = form.get("code")
    if kind == "PLAN":
        return ("Mẫu số 02 · Phụ lục IV", source["organization"], "KẾ HOẠCH",
                f"Giảm nhẹ phát thải khí nhà kính của cơ sở {facility}", "TM. TỔ CHỨC")
    if kind == "RESULT":
        return ("Mẫu số 02 · Phụ lục III", facility, "BÁO CÁO",
                f"Kết quả giảm nhẹ phát thải khí nhà kính của cơ sở {facility} năm {year}", "TM. TỔ CHỨC")
    years = f"{int(year) - 1} và {year}" if kind == "PAIR" else year
    return ("Mẫu số 06", facility, "BÁO CÁO", f"Kết quả kiểm kê khí nhà kính cho năm {years}",
            "ĐẠI DIỆN CỦA CƠ SỞ")


def reduction_sections(payload, inventory, missing):
    form = payload["form"]
    fields = form["fields"]
    source = payload["snapshot"]["input"]
    report = payload["snapshot"]["report"]
    year = source["start"][:4]

    def field(key):
        return fields.get(key) or missing

    if form["code"] == "PLAN":
        targets = []
        for target in range(2026, 2031):
            baseline = fields.get(f"base{target}")
            reduction = fields.get(f"cut{target}")
            if baseline and reduction:
                limit = Decimal(baseline) - Decimal(reduction)
                targets.append((f"Năm {target} (tCO₂e)",
                                f"Kịch bản {baseline} · Mục tiêu giảm {reduction} · Còn lại {limit}"))
            else:
                targets.append((f"Năm {target} (tCO₂e)", missing))
        return [
            ("I. Thông tin của cơ sở", inventory[0][1]),
            ("II. Kết quả kiểm kê khí nhà kính và dự kiến phát thải của cơ sở", [
                ("Kết quả kiểm kê năm " + year + " (tCO₂e)", report["total"]),
                ("Ranh giới kiểm kê", field("boundary")),
                ("Diễn giải kết quả", field("inventory")),
                ("Phương pháp và số liệu đầu vào của kịch bản chưa giảm nhẹ", field("scenario")),
            ]),
            ("III. Mục tiêu và biện pháp giảm nhẹ phát thải khí nhà kính", [
                ("Biện pháp, hoạt động và mục tiêu", field("measures")), *targets,
            ]),
            ("IV. Kế hoạch thực hiện giảm nhẹ phát thải khí nhà kính", [
                ("Phương thức thực hiện, tiến độ và nguồn lực", field("execution")),
                ("Đơn vị phụ trách", field("owner")),
                ("Phương pháp đo đạc lượng giảm phát thải", field("measurement")),
            ]),
            ("V. Hoạt động giám sát, đánh giá", [("Giám sát và đánh giá", field("monitoring"))]),
            ("VI. Chế độ báo cáo theo quy định của pháp luật", [("Chế độ báo cáo", field("reporting"))]),
        ]

    gases = sorted({entry["factor"]["gas"] for entry in report["entries"]})
    sources = sorted({row["category"] for row in source["rows"]})
    return [
        inventory[0],
        ("II. Thông tin về phát thải khí nhà kính và các biện pháp giảm nhẹ phát thải khí nhà kính tại cơ sở", [
            ("1. Ranh giới và phạm vi hoạt động", field("boundary")),
            ("2. Cơ sở hạ tầng, công nghệ và hoạt động", field("infrastructure")),
            ("3. Nguồn phát thải", ", ".join(sources)),
            ("Bể hấp thụ khí nhà kính", field("sinks")),
            ("Các khí ghi nhận trong sổ", ", ".join(gases)),
            ("4. Dự kiến phát thải khi chưa áp dụng biện pháp (tCO₂e)", field("baseline")),
            ("Căn cứ kịch bản", field("scenario")),
            ("5. Công nghệ và biện pháp đã áp dụng", field("measures")),
        ]),
        ("III. Kết quả thực hiện giảm nhẹ phát thải khí nhà kính của cơ sở", [
            ("1. Phương pháp tính mức giảm", field("method")),
            ("2. Phương pháp thu thập số liệu hoạt động", field("collection")),
            ("3. Kết quả thu thập số liệu hoạt động", field("activity")),
            ("Phát thải theo sổ kiểm kê năm " + year + " (tCO₂e)", report["total"]),
            ("4. Kết quả giảm nhẹ năm " + year + " (tCO₂e)", field("achieved")),
            ("Căn cứ kết quả theo từng biện pháp", field("evidence")),
            ("5. Độ tin cậy và độ không chắc chắn", field("assessment")),
        ]),
    ]
