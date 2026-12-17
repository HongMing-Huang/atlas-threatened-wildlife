import { describe, expect, it } from "vitest";
import { handleSnapshotApi, type Snapshot } from "./snapshot-api";

function species(overrides: Partial<Snapshot["species"][number]>): Snapshot["species"][number] {
  return {
    id: "a",
    nameEn: "Alpha",
    nameZh: "",
    scientificName: "Alpha alpha",
    taxon: "mammal",
    category: "CR",
    categorySource: "wikidata",
    categorySourceUrl: null,
    occurrenceCount: 100,
    countryCount: 1,
    trend: null,
    dataStatus: "live",
    lat: 0,
    lng: 0,
    image: null,
    imageCredit: null,
    imageLicense: null,
    imageSourceUrl: null,
    countries: [{ code: "AAA", name: "Aland", occurrences: 100 }],
    ...overrides,
  };
}

const snapshot: Snapshot = {
  generatedAt: "2026-12-10T00:00:00.000Z",
  health: {},
  meta: {
    release: { id: "rel-2", publishedAt: "2026-12-10T00:00:00.000Z" },
    total: 3,
    tracked: 3,
    categories: { CR: 1, VU: 1, EW: 1 },
    taxons: { mammal: 3 },
    taxonLabels: { mammal: "Mammals" },
    countries: [],
    licenses: [],
    sources: {},
    sync: {},
    writers: false,
  },
  releases: [],
  catalog: [],
  species: [
    species({ id: "a" }),
    species({
      id: "b",
      nameEn: "Beta",
      category: "VU",
      occurrenceCount: 50,
      countries: [
        { code: "AAA", name: "Aland", occurrences: 40 },
        { code: "BBB", name: "Bland", occurrences: 10 },
      ],
      countryCount: 2,
    }),
    species({
      id: "c",
      nameEn: "Gamma",
      category: "EW",
      occurrenceCount: 10,
      countries: [{ code: "BBB", name: "Bland", occurrences: 10 }],
    }),
  ],
  details: {
    a: { threats: [{ label: "x" }, { label: "y" }], previous: { occurrenceCount: 80 } },
    b: { threats: [], previous: null },
    c: { threats: [], previous: null },
  },
  regions: [],
  points: {
    release: { id: "rel-2" },
    species: [
      { id: "a", nameEn: "Alpha", category: "CR" },
      { id: "b", nameEn: "Beta", category: "VU" },
    ],
    points: [
      [0, 0, 0],
      [1, 1, 1],
      [2, 2, 1],
    ],
  },
  leaderboards: {},
  comparison: {
    state: "ok",
    from: { id: "rel-1" },
    to: { id: "rel-2" },
    total: 1,
    items: [
      {
        species_id: "a",
        old_category: "CR",
        new_category: "EW",
        reason: "source_upgrade",
        kind: "category_change",
      },
    ],
  },
  contributions: [{ id: 1, status: "pending" }],
  sync: { latest: { status: "success" } },
};

const call = (path: string, query = "", method = "GET") => {
  const url = new URL(`http://local${path}${query ? `?${query}` : ""}`);
  const result = handleSnapshotApi(snapshot, url.pathname, url.searchParams, method);
  if (!result) throw new Error("route not handled");
  return result;
};

describe("snapshot api", () => {
  it("sorts species by conservation risk and filters by level", () => {
    const all = call("/api/species") as { body: { total: number; items: Array<{ id: string }> } };
    expect(all.body.total).toBe(3);
    expect(all.body.items.map((item) => item.id)).toEqual(["a", "b", "c"]);

    const cr = call("/api/species", "level=CR") as { body: { items: Array<{ id: string }> } };
    expect(cr.body.items.map((item) => item.id)).toEqual(["a"]);
  });

  it("excludes non-threatened statuses from default leaderboards", () => {
    const board = call("/api/leaderboard", "board=species") as {
      body: { total: number; items: Array<{ id: string; threatCount: number }> };
    };
    expect(board.body.total).toBe(2);
    expect(board.body.items.map((item) => item.id)).toEqual(["a", "b"]);
    expect(board.body.items[0].threatCount).toBe(2);
  });

  it("aggregates regional urgency with 3/2/1 weights", () => {
    const regions = call("/api/regions") as {
      body: { items: Array<{ code: string; score: number; speciesCount: number }> };
    };
    expect(regions.body.items).toEqual([
      { code: "AAA", name: "Aland", speciesCount: 2, score: 4, categories: { CR: 1, EN: 0, VU: 1 }, occurrences: 140 },
      { code: "BBB", name: "Bland", speciesCount: 1, score: 1, categories: { CR: 0, EN: 0, VU: 1 }, occurrences: 10 },
    ]);
  });

  it("filters comparison items by level", () => {
    const ew = call("/api/comparison", "level=EW") as { body: { total: number } };
    expect(ew.body.total).toBe(1);
    const cr = call("/api/comparison", "level=CR") as { body: { total: number } };
    expect(cr.body.total).toBe(1);
    const vu = call("/api/comparison", "level=VU") as { body: { total: number } };
    expect(vu.body.total).toBe(0);
  });

  it("filters global points by level", () => {
    const all = call("/api/points") as {
      body: { species: Array<{ id: string }>; points: Array<[number, number, number]> };
    };
    expect(all.body.points).toHaveLength(3);
    const cr = call("/api/points", "level=CR") as {
      body: { species: Array<{ id: string }>; points: Array<[number, number, number]> };
    };
    expect(cr.body.species.map((entry) => entry.id)).toEqual(["a"]);
    expect(cr.body.points).toEqual([[0, 0, 0]]);
  });

  it("rejects writes in snapshot mode", () => {
    const result = call("/api/contributions", "", "POST");
    expect(result.status).toBe(503);
  });
});
