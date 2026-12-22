#!/usr/bin/env python3
"""
measure_stages.py — Diagnostic / profiling script kept in reports/phase-0/.
Times individual stages of the extraction pipeline on target PDFs without modifying source code.
"""

import sys
import os
import time
import json

sys.path.insert(0, os.path.abspath("python/src"))
import fitz
import pdf_chapter_extractor as extractor

PDFS = [
    ("loki/PDF Library/09_AI_Reference_Library/02_The_Task_Decomposition_Bible/02_The_Task_Decomposition_Bible.pdf", "Task Decomposition Bible"),
    ("loki/PDF Library/04_Context_Engineering/01_The_RAG_Masterclass/01_The_RAG_Masterclass.pdf", "The RAG Masterclass"),
    ("loki/PDF Library/00_Individual_References/Lokesh_resume/Lokesh_resume.pdf", "Lokesh Resume")
]

results = []

for pdf_path, label in PDFS:
    print(f"\n=======================================================")
    print(f"Profiling: {label} ({pdf_path})")
    print(f"=======================================================")
    
    t0 = time.perf_counter()
    doc = fitz.open(pdf_path)
    total_pages = len(doc)
    t_open = time.perf_counter() - t0
    
    t0 = time.perf_counter()
    page_texts = [extractor.clean_text(doc[p].get_text("text")) for p in range(total_pages)]
    total_doc_words = sum(len(t.split()) for t in page_texts)
    t_text_extract = time.perf_counter() - t0
    
    t0 = time.perf_counter()
    # Document title extraction
    meta_title = doc.metadata.get("title", "").strip() if doc.metadata else ""
    if extractor.is_dummy_title(meta_title):
        meta_title = ""
    t_title = time.perf_counter() - t0
    
    # Tier 1: Bookmarks / Outline
    t0 = time.perf_counter()
    toc = doc.get_toc()
    raw_markers_t1 = extractor.select_optimal_toc_markers(toc, total_pages)
    t_tier1 = time.perf_counter() - t0
    tier1_found = len(raw_markers_t1) > 0
    
    # Tier 2: Regex / Keyword page scan
    t0 = time.perf_counter()
    # Simulate the page scan loop
    tier2_ran = False
    raw_markers_t2 = []
    if not raw_markers_t1:
        tier2_ran = True
        # Call the main extractor to get the exact markers it selected
        full_res = extractor.parse_with_pymupdf(pdf_path, label)
    t_scan = time.perf_counter() - t0
    
    # Check visual typography timing
    t0 = time.perf_counter()
    vis_markers = extractor.detect_visual_headings_pymupdf(doc, total_pages, meta_title or label)
    t_vis = time.perf_counter() - t0
    
    # Check semantic partition timing
    t0 = time.perf_counter()
    sem_markers = extractor.partition_unstructured_pages(page_texts, total_pages, meta_title or label)
    t_sem = time.perf_counter() - t0
    
    # Measure overall parse_with_pymupdf time
    t0 = time.perf_counter()
    full_result = extractor.parse_with_pymupdf(pdf_path, label)
    t_total = time.perf_counter() - t0
    
    # Determine which tier produced full_result:
    # If raw_markers_t1 > 0 -> Tier 1 (Bookmarks)
    # Else if full_result['has_explicit_structure'] is True:
    #   if any explicit chapter in result:
    #     could be Tier 2 (regex scan) or Tier 3 (visual typography)
    if tier1_found:
        producing_tier = "Tier 1: Document Outline / Bookmarks (doc.get_toc())"
        tier_citation = "pdf_chapter_extractor.py:930-932"
    else:
        # Check if regex scan produced it or visual headings produced it
        # In parse_with_pymupdf:
        # Regex scan is L935-1106
        # Visual headings is L1109-1111
        # Semantic partition is L1114-1116
        if full_result["has_explicit_structure"]:
            # Did visual headings match the exact markers?
            vis_titles = [m["title"] for m in vis_markers]
            full_titles = [c["title"] for c in full_result["chapters"]]
            if vis_markers and vis_titles == full_titles:
                producing_tier = "Tier 3: Visual Typography (detect_visual_headings_pymupdf)"
                tier_citation = "pdf_chapter_extractor.py:1109-1111"
            else:
                producing_tier = "Tier 2: Regex / Keyword Page Scan"
                tier_citation = "pdf_chapter_extractor.py:935-1106"
        else:
            producing_tier = "Tier 4: Semantic Lexical Partitioning (partition_unstructured_pages)"
            tier_citation = "pdf_chapter_extractor.py:1114-1116"
            
    doc.close()
    
    info = {
        "pdf": label,
        "path": pdf_path,
        "total_pages": total_pages,
        "total_words": total_doc_words,
        "total_chapters": full_result["total_chapters"],
        "has_explicit_structure": full_result["has_explicit_structure"],
        "producing_tier": producing_tier,
        "tier_citation": tier_citation,
        "toc_bookmarks_count": len(toc),
        "visual_markers_count": len(vis_markers),
        "timing_breakdown_ms": {
            "doc_open": round(t_open * 1000, 2),
            "text_extraction": round(t_text_extract * 1000, 2),
            "title_extraction": round(t_title * 1000, 2),
            "tier1_bookmarks_eval": round(t_tier1 * 1000, 2),
            "tier2_regex_page_scan": round(t_scan * 1000, 2),
            "tier3_visual_typography_eval": round(t_vis * 1000, 2),
            "tier4_semantic_partition_eval": round(t_sem * 1000, 2),
            "total_parse_with_pymupdf_wall_ms": round(t_total * 1000, 2)
        }
    }
    results.append(info)
    print(json.dumps(info, indent=2))

with open("reports/phase-0/stage_measurements.json", "w") as out:
    json.dump(results, out, indent=2)

print("\nStage measurements successfully written to reports/phase-0/stage_measurements.json")
