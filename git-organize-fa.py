#!/usr/bin/env python3
# مرتب‌سازی فایل‌های آموزشی با git mv
# اجرا: python3 git-organize-fa.py
# این فایل را در ریشهٔ مخزن Git قرار دهید و از همان‌جا اجرا کنید.

from pathlib import Path
import subprocess
import sys
import unicodedata

ROOT = Path.cwd()

# نام‌ها عمداً بر اساس نام‌های قابل‌مشاهده در فهرست ورودی تنظیم شده‌اند.
# برای فایل‌هایی که حروف نامرئی یونیکد دارند، تطبیقِ نرمال‌شده انجام می‌شود.
GROUPS = {
    "زیست‌شناسی و بیوشیمی": {
        "سلول و اندامک‌ها": [
            ("1-(I) the Cell & structure.ppt", "ساختار و اجزای سلول.ppt"),
            ("cell mem and cytoplasm final.pptx", "غشای سلولی و سیتوپلاسم.pptx"),
            ("Nucleus of the cell.pptx", "هستهٔ سلول.pptx"),
            ("جلسه آخر فیزیولوژی سلول.pdf", "جزوهٔ جلسهٔ پایانی فیزیولوژی سلول.pdf"),
        ],
        "کربوهیدرات‌ها": [
            ("(I) carbohydrate.ppt", "کربوهیدرات‌ها ۱.ppt"),
            ("(II) carbohydrate.ppt", "کربوهیدرات‌ها ۲.ppt"),
        ],
        "اسیدهای آمینه و پروتئین‌ها": [
            ("(II) AA.ppt", "اسیدهای آمینه.ppt"),
            ("Amino Acid-Neucleic Acid.pdf", "اسیدهای آمینه و اسیدهای نوکلئیک.pdf"),
            ("(V) Myoglobin and Hemoglobin.ppt", "میوگلوبین و هموگلوبین.ppt"),
        ],
        "نوکلئوتیدها و اسیدهای نوکلئیک": [
            ("(I) NUCLEOTIDES.ppt", "نوکلئوتیدها ۱.ppt"),
            ("(VII) NUCLEOTIDES.ppt", "نوکلئوتیدها ۷.ppt"),
        ],
        "هورمون‌ها": [
            ("(X) hormones.ppt", "هورمون‌ها.ppt"),
        ],
        "بیوشیمی عمومی": [
            ("Biochemistry-1.pdf", "بیوشیمی ۱.pdf"),
        ],
    },
    "فیزیولوژی": {
        "خون": [
            ("فیزیولوژی خون 1.pdf", "فیزیولوژی خون - بخش ۱.pdf"),
            ("فیزیولوژی خون 2.pdf", "فیزیولوژی خون - بخش ۲.pdf"),
            ("فیزیولوژی خون 3 .pdf", "فیزیولوژی خون - بخش ۳.pdf"),
            ("بافت خون.pdf", "بافت خون.pdf"),
        ],
        "عضله": [
            ("عضله.pdf", "فیزیولوژی عضله.pdf"),
        ],
        "مباحث پایه": [
            ("فیزیولوژی سه جلسه اول.pdf", "فیزیولوژی - سه جلسهٔ اول.pdf"),
        ],
    },
    "بافت‌شناسی و آناتومی": {
        "بافت‌شناسی": [
            ("Histology.pdf", "بافت‌شناسی.pdf"),
            ("بافت پایه(1).pdf", "بافت پایه.pdf"),
            ("بافت پوست.pdf", "بافت پوست.pdf"),
            ("بافت پوششی.pdf", "بافت پوششی.pdf"),
            ("بافت پیوندی.pdf", "بافت پیوندی.pdf"),
            ("بافت عصبی.pdf", "بافت عصبی.pdf"),
            ("استخوان و غضروف.pdf", "استخوان و غضروف.pdf"),
        ],
        "آناتومی": [
            ("Anatomy.pdf", "آناتومی.pdf"),
        ],
    },
    "فیزیک پزشکی و تصویربرداری": {
        "پرتو ایکس": [
            ("2-X Ray and Applications - Copy.pptx", "پرتو ایکس و کاربردهای آن.pptx"),
            ("X Ray and Applications - Copy.pdf", "پرتو ایکس و کاربردهای آن.pdf"),
            ("تیوب اشعه ایکس1.rar", "لولهٔ مولد پرتو ایکس - بخش ۱.rar"),
            ("تیوب اشعه ایکس 2.rar", "لولهٔ مولد پرتو ایکس - بخش ۲.rar"),
        ],
        "امواج الکترومغناطیسی": [
            ("1امواج الکترومغناطیسی.rar", "امواج الکترومغناطیسی - بخش ۱.rar"),
            ("امواج الکترومغناطیس 2.rar", "امواج الکترومغناطیسی - بخش ۲.rar"),
            ("امواج الکترومغناطیسی 3.rar", "امواج الکترومغناطیسی - بخش ۳.rar"),
            ("امواج الکترومغناطیسی 4.rar", "امواج الکترومغناطیسی - بخش ۴.rar"),
        ],
        "برهم‌کنش پرتو با ماده": [
            ("3.interaction with matter.rar", "برهم‌کنش پرتو با ماده.rar"),
        ],
        "کاربردهای پزشکی": [
            ("کاربرد در پزشکی.pdf", "کاربردهای پرتوها در پزشکی.pdf"),
        ],
    },
    "زبان انگلیسی": {
        "جزوه‌ها و منابع": [
            ("جزوه کامل انگلیسی.pdf", "جزوهٔ کامل زبان انگلیسی.pdf"),
            ("زبان پیش دانشگاهی.pdf", "زبان پیش‌دانشگاهی.pdf"),
            ("زبان پیش دانشگاهی (1).pdf", "زبان پیش‌دانشگاهی - بخش ۱.pdf"),
            ("زبان پیش دانشگاهی (2).pdf", "زبان پیش‌دانشگاهی - بخش ۲.pdf"),
            ("زبان پیش دانشگاهی استاد صادقیان.pdf", "جزوهٔ زبان پیش‌دانشگاهی - استاد صادقیان.pdf"),
        ],
        "آزمون‌ها و نمونه‌سؤال‌ها": [
            ("امتحان_مجازی_مزین_زبان_پیش_دانشگاهی.pdf", "آزمون مجازی زبان پیش‌دانشگاهی - مزین.pdf"),
            ("امتحان_مجازی_مزین_زبان_پیش_دانشگاهی (1).pdf", "آزمون مجازی زبان پیش‌دانشگاهی - مزین - نسخه ۱.pdf"),
            ("امتحان_مجازی_مزین_زبان_پیش_دانشگاهی (2).pdf", "آزمون مجازی زبان پیش‌دانشگاهی - مزین - نسخه ۲.pdf"),
            ("نمونه_سوال_99_زبان_عمومی_پزشکی_استاد_مزین.pdf", "نمونه‌سؤال زبان عمومی پزشکی - سال ۱۳۹۹ - استاد مزین.pdf"),
            ("نمونه سوال زبان پیش.zip", "نمونه‌سؤال‌های زبان پیش‌دانشگاهی.zip"),
        ],
    },
    "بهداشت و دروس عمومی": {
        "بهداشت عمومی": [
            ("CM1 تعریف بهداشت عمومی.ppt", "تعریف بهداشت عمومی.ppt"),
        ],
        "معارف": [
            ("اندیشه اسلامی.pptx", "اندیشهٔ اسلامی.pptx"),
        ],
    },
    "جزوه‌ها و فایل‌های کلاسی": {
        "فایل‌های دریافت‌شده از کلاس": [
            ("_www_skyroom_online_108324_2aa4f4f7_cb4f_45a5_ab44_6ff0b54ca8e8.docx", "جزوهٔ کلاس آنلاین - ۱.docx"),
            ("_www_skyroom_online_108324_39dbdba2_6039_4bf5_a9d1_257be46bf4ed.pdf", "جزوهٔ کلاس آنلاین - ۲.pdf"),
            ("_www_skyroom_online_108324_52a54b53_4a30_4490_aa78_36397da96335.pdf", "جزوهٔ کلاس آنلاین - ۳.pdf"),
            ("_www_skyroom_online_108324_a99ea839_956e_44a7_b89f_d92c506cc8d8.pptx", "اسلایدهای کلاس آنلاین - ۱.pptx"),
            ("_www_skyroom_online_108324_d358ac6d_5a10_4270_b881_93fcd62562c3.pdf", "جزوهٔ کلاس آنلاین - ۴.pdf"),
        ],
        "سایر جزوه‌ها": [
            ("اصطلاحات_compressed.pdf", "اصطلاحات.pdf"),
            ("CamScanner 11-06-2025 10.20(1).pdf", "اسکن جزوه - ۱۱ خرداد ۱۴۰۴.pdf"),
            ("bahman 1403.pdf", "جزوهٔ بهمن ۱۴۰۳.pdf"),
            ("نیم رخ تحصیلی نهاییی مصوب ۱۴۰۵.pdf", "نیم‌رخ تحصیلی نهایی مصوب ۱۴۰۵.pdf"),
        ],
    },
    "پروژه وب": {
        "": [
            ("index.html", "صفحهٔ اصلی.html"),
            ("style.css", "شیوه‌نامهٔ ظاهری.css"),
            ("app.js", "برنامهٔ وب.js"),
            ("config.js", "تنظیمات.js"),
        ],
    },
}

def norm(value):
    value = unicodedata.normalize("NFKC", value)
    return "".join(ch for ch in value if unicodedata.category(ch) != "Cf").strip()

def git(*args):
    return subprocess.run(["git", *args], cwd=ROOT, check=True)

def main():
    if not (ROOT / ".git").exists():
        print("خطا: این اسکریپت را در ریشهٔ یک مخزن Git اجرا کنید.", file=sys.stderr)
        return 2

    # ایندکس نام‌ها بدون نویسه‌های نامرئی، برای پشتیبانی از نام‌های کپی‌شده از ویندوز.
    moved = set()
    errors = []
    for top, sections in GROUPS.items():
        for section, files in sections.items():
            dest_dir = Path(top) / section if section else Path(top)
            for original, new_name in files:
                matches = [
                    p for p in ROOT.iterdir()
                    if p.is_file() and norm(p.name) == norm(original)
                ]
                if not matches:
                    errors.append(f"پیدا نشد: {original}")
                    continue
                if len(matches) > 1:
                    errors.append(f"نام مبهم (بیش از یک مورد): {original}")
                    continue
                src = matches[0]
                if src in moved:
                    continue
                dest_dir.mkdir(parents=True, exist_ok=True)
                dest = dest_dir / new_name
                if dest.exists():
                    errors.append(f"مقصد از قبل وجود دارد: {dest}")
                    continue
                git("mv", "--", str(src), str(dest))
                moved.add(src)
                print(f"{src.name}  ->  {dest}")

    print(f"\nتعداد فایل‌های جابه‌جا‌شده: {len(moved)}")
    if errors:
        print("\nمواردی که نیاز به بررسی دستی دارند:")
        for item in errors:
            print(" - " + item)
    print("\nبرای بازبینی تغییرات اجرا کنید: git status --short")
    print("این اسکریپت هیچ commitای ایجاد نمی‌کند.")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
