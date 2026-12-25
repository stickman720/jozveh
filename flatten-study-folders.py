
#!/usr/bin/env python3
# Flatten study folders into one-level directories.

from pathlib import Path

ROOT = Path(__file__).resolve().parent

CATEGORIES = [
    "بافت‌شناسی و آناتومی",
    "بهداشت و دروس عمومی",
    "جزوه‌ها و فایل‌های کلاسی",
    "زبان انگلیسی",
    "زیست‌شناسی و بیوشیمی",
    "فیزیک پزشکی و تصویربرداری",
    "فیزیولوژی",
]


def flatten(category):
    base = ROOT / category

    if not base.is_dir():
        print(f"پوشه پیدا نشد: {category}")
        return

    moved = 0
    conflicts = []

    files = sorted(
        (p for p in base.rglob("*") if p.is_file()),
        key=lambda p: len(p.parts),
        reverse=True,
    )

    for source in files:
        if source.parent == base:
            continue

        destination = base / source.name

        if destination.exists():
            conflicts.append(str(source.relative_to(ROOT)))
            continue

        source.rename(destination)
        moved += 1
        print(f"انتقال: {source.name}")

    directories = sorted(
        (p for p in base.rglob("*") if p.is_dir()),
        key=lambda p: len(p.parts),
        reverse=True,
    )

    for directory in directories:
        try:
            directory.rmdir()
        except OSError:
            pass

    print(f"\n{category}: {moved} فایل منتقل شد.")

    for conflict in conflicts:
        print(f"تداخل نام؛ منتقل نشد: {conflict}")


def main():
    print("شروع مرتب‌سازی...\n")

    for category in CATEGORIES:
        flatten(category)

    print("\nعملیات پایان یافت.")
    print("بررسی تغییرات: git status --short")


if __name__ == "__main__":
    main()
