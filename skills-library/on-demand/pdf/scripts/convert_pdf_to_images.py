import io
import os
import sys


def convert(pdf_path, output_dir, max_dim=1000):
    """Render every PDF page to PNG.

    Uses PyMuPDF (pure wheel, no external binaries). Falls back to pdf2image only
    when PyMuPDF is unavailable and poppler is installed.
    """
    os.makedirs(output_dir, exist_ok=True)
    try:
        import pymupdf
    except ImportError:
        from pdf2image import convert_from_path

        images = convert_from_path(pdf_path, dpi=200)
        for i, image in enumerate(images):
            width, height = image.size
            if width > max_dim or height > max_dim:
                scale = min(max_dim / width, max_dim / height)
                image = image.resize((int(width * scale), int(height * scale)))
            path = os.path.join(output_dir, f"page_{i + 1}.png")
            image.save(path)
            print(f"Saved page {i + 1} as {path} (size: {image.size})")
        print(f"Converted {len(images)} pages to PNG images")
        return

    from PIL import Image

    doc = pymupdf.open(pdf_path)
    zoom = 200 / 72
    for i, page in enumerate(doc):
        pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False)
        image = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
        width, height = image.size
        if width > max_dim or height > max_dim:
            scale = min(max_dim / width, max_dim / height)
            image = image.resize((int(width * scale), int(height * scale)))
        path = os.path.join(output_dir, f"page_{i + 1}.png")
        image.save(path)
        print(f"Saved page {i + 1} as {path} (size: {image.size})")
    print(f"Converted {doc.page_count} pages to PNG images")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        print("Usage: convert_pdf_to_images.py [input pdf] [output directory]")
        sys.exit(1)
    convert(sys.argv[1], sys.argv[2])
