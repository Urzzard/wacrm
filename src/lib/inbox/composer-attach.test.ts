import { describe, expect, it } from "vitest";
import {
  classifyFile,
  dragHasFiles,
  firstFile,
  fitScale,
  namePastedFile,
  screenshotName,
  type AcceptMap,
} from "./composer-attach";

const ACCEPT: AcceptMap = {
  image: "image/png,image/jpeg,image/webp",
  video: "video/mp4,video/3gpp",
  document: "application/pdf,text/plain",
};

function dataTransfer(opts: {
  files?: File[];
  items?: Array<{ kind: string; file?: File }>;
  types?: string[];
}): DataTransfer {
  return {
    files: opts.files ?? [],
    items: (opts.items ?? []).map((i) => ({
      kind: i.kind,
      getAsFile: () => i.file ?? null,
    })),
    types: opts.types ?? [],
  } as unknown as DataTransfer;
}

describe("classifyFile", () => {
  it("maps accepted MIME types to their kind", () => {
    expect(classifyFile({ type: "image/png" }, ACCEPT)).toBe("image");
    expect(classifyFile({ type: "video/mp4" }, ACCEPT)).toBe("video");
    expect(classifyFile({ type: "application/pdf" }, ACCEPT)).toBe("document");
  });

  it("rejects unsupported or unknown types", () => {
    expect(classifyFile({ type: "image/gif" }, ACCEPT)).toBeNull();
    expect(classifyFile({ type: "application/zip" }, ACCEPT)).toBeNull();
    expect(classifyFile({ type: "" }, ACCEPT)).toBeNull();
  });

  it("ignores case", () => {
    expect(classifyFile({ type: "IMAGE/JPEG" }, ACCEPT)).toBe("image");
  });
});

describe("firstFile", () => {
  it("returns null for text-only or missing data", () => {
    expect(firstFile(null)).toBeNull();
    expect(firstFile(dataTransfer({ items: [{ kind: "string" }] }))).toBeNull();
  });

  it("prefers the files list", () => {
    const f = new File(["x"], "a.png", { type: "image/png" });
    expect(firstFile(dataTransfer({ files: [f] }))).toBe(f);
  });

  it("falls back to file items (clipboard screenshots)", () => {
    const f = new File(["x"], "image.png", { type: "image/png" });
    const dt = dataTransfer({ items: [{ kind: "string" }, { kind: "file", file: f }] });
    expect(firstFile(dt)).toBe(f);
  });
});

describe("dragHasFiles", () => {
  it("detects file drags only", () => {
    expect(dragHasFiles(dataTransfer({ types: ["Files"] }))).toBe(true);
    expect(dragHasFiles(dataTransfer({ types: ["text/plain"] }))).toBe(false);
    expect(dragHasFiles(null)).toBe(false);
  });
});

describe("screenshotName / namePastedFile", () => {
  const now = new Date(2026, 11, 2, 15, 30, 45);

  it("builds a timestamped name with the right extension", () => {
    expect(screenshotName("image/png", now)).toBe("captura-20261202-153045.png");
    expect(screenshotName("image/jpeg", now)).toBe("captura-20261202-153045.jpg");
  });

  it("renames generic clipboard names", () => {
    const f = new File(["x"], "image.png", { type: "image/png" });
    const named = namePastedFile(f, now);
    expect(named.name).toBe("captura-20261202-153045.png");
    expect(named.type).toBe("image/png");
  });

  it("keeps real file names", () => {
    const f = new File(["x"], "factura.pdf", { type: "application/pdf" });
    expect(namePastedFile(f, now)).toBe(f);
  });
});

describe("fitScale", () => {
  it("only scales down", () => {
    expect(fitScale(1000, 500, 2000)).toBe(1);
    expect(fitScale(4000, 2000, 2000)).toBe(0.5);
    expect(fitScale(1000, 4000, 2000)).toBe(0.5);
  });
});
