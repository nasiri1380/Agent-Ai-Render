#!/usr/bin/env python3
import sys, json, os, tempfile
from datetime import datetime
from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT, TA_LEFT, TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, KeepTogether

def rtl(s):
    s = str(s or "")
    try:
        import arabic_reshaper
        from bidi.algorithm import get_display
        return get_display(arabic_reshaper.reshape(s))
    except Exception:
        return s

def esc(s):
    return str(s or "").replace("&","&amp;").replace("<","&lt;").replace(">","&gt;")

def main():
    out = sys.argv[1]
    data = json.load(sys.stdin)
    title = str(data.get("title") or "برنامه شخصی")
    subtitle = str(data.get("subtitle") or "")
    events = data.get("events") or []
    if not isinstance(events, list) or len(events) > 250:
        raise ValueError("invalid events")
    font = None
    candidates = [
      "/usr/share/fonts/truetype/noto/NotoNaskhArabic-Regular.ttf",
      "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
    ]
    for p in candidates:
        if os.path.exists(p):
            pdfmetrics.registerFont(TTFont("Planner", p)); font = "Planner"; break
    if not font: font = "Helvetica"
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle("PlannerTitle", parent=styles["Title"], fontName=font, fontSize=20, leading=28, alignment=TA_RIGHT, textColor=colors.HexColor("#183153"), spaceAfter=5*mm)
    normal = ParagraphStyle("PlannerNormal", parent=styles["Normal"], fontName=font, fontSize=10, leading=16, alignment=TA_RIGHT, wordWrap="CJK")
    small = ParagraphStyle("PlannerSmall", parent=normal, fontSize=8, leading=12, textColor=colors.HexColor("#536273"))
    doc = SimpleDocTemplate(out, pagesize=A4, rightMargin=17*mm, leftMargin=17*mm, topMargin=16*mm, bottomMargin=16*mm, title=title, author="Personal Planner")
    story = [Paragraph(rtl(esc(title)), title_style)]
    if subtitle: story += [Paragraph(rtl(esc(subtitle)), small), Spacer(1,4*mm)]
    story += [Paragraph(rtl(esc("خلاصه برنامه")), normal), Spacer(1,2*mm)]
    done = sum(1 for x in events if x.get("status") == "done")
    skipped = sum(1 for x in events if x.get("status") == "skipped")
    story += [Paragraph(rtl(esc("تعداد برنامه‌ها: %d | انجام‌شده: %d | انجام‌نشده: %d" % (len(events),done,skipped))), small), Spacer(1,5*mm)]
    rows = [[Paragraph(rtl(esc(x)), normal) for x in ["زمان","برنامه","وضعیت","توضیحات"]]]
    for e in events:
        start = str(e.get("start") or "")
        end = str(e.get("end") or "")
        when = (start + (" تا " + end if end else "")).strip()
        status = {"done":"انجام شد","skipped":"انجام نشد","scheduled":"در انتظار"}.get(e.get("status"),str(e.get("status") or ""))
        rows.append([
          Paragraph(rtl(esc(when)), small),
          Paragraph(rtl(esc(e.get("title"))), normal),
          Paragraph(rtl(esc(status)), small),
          Paragraph(rtl(esc(e.get("notes") or e.get("reason") or "")), small)
        ])
    table = Table(rows, colWidths=[38*mm,55*mm,25*mm,58*mm], repeatRows=1, hAlign="RIGHT")
    table.setStyle(TableStyle([
      ("BACKGROUND",(0,0),(-1,0),colors.HexColor("#eaf0f7")),
      ("GRID",(0,0),(-1,-1),0.35,colors.HexColor("#cbd5e1")),
      ("VALIGN",(0,0),(-1,-1),"TOP"),
      ("LEFTPADDING",(0,0),(-1,-1),5),("RIGHTPADDING",(0,0),(-1,-1),5),
      ("TOPPADDING",(0,0),(-1,-1),6),("BOTTOMPADDING",(0,0),(-1,-1),6)
    ]))
    story.append(table)
    doc.build(story)
    print(json.dumps({"ok":True,"bytes":os.path.getsize(out)}))

if __name__ == "__main__":
    try: main()
    except Exception as e:
        print(json.dumps({"ok":False,"error":str(e)[:200]})); sys.exit(1)
