// The muscle catalogue: 8 regions, 19 gym groups, 36 muscles. Muscle ids are
// what exercises store in primary_muscles / secondary_muscles. The groups and
// names match the body map confirmed on 2026-12-04 (see components/BodyMap.tsx).

export type Muscle = { id: string; name: string; full: string; group: string; region: string };
export type Group = { id: string; name: string; region: string; muscles: string[] };
export type Region = { id: string; name: string; groups: string[] };

const TREE: [string, string, [string, string, [string, string, string][]][]][] = [
  ["chest", "Chest", [["chest", "Chest", [
    ["chest-upper", "Upper chest", "Clavicular pec"],
    ["chest-lower", "Mid & lower chest", "Sternal pec"],
    ["serratus", "Serratus", "Serratus anterior"],
  ]]]],
  ["shoulders", "Shoulders", [["shoulders", "Shoulders", [
    ["delt-front", "Front delt", "Anterior deltoid"],
    ["delt-side", "Side delt", "Lateral deltoid"],
    ["delt-rear", "Rear delt", "Posterior deltoid"],
  ]]]],
  ["back", "Back", [
    ["traps", "Traps", [
      ["traps-upper", "Upper traps", "Upper trapezius"],
      ["traps-mid", "Mid traps", "Middle trapezius"],
      ["traps-lower", "Lower traps", "Lower trapezius"],
    ]],
    ["upper-back", "Upper back", [
      ["rhomboids", "Rhomboids", "Rhomboids, under the traps"],
      ["teres-major", "Teres major", "Teres major"],
      ["rotator-cuff", "Rotator cuff", "Infraspinatus and teres minor"],
    ]],
    ["lats", "Lats", [["lats", "Lats", "Latissimus dorsi"]]],
    ["lower-back", "Lower back", [["erectors", "Lower back", "Erector spinae"]]],
  ]],
  ["arms", "Arms", [
    ["biceps", "Biceps", [
      ["biceps", "Biceps", "Biceps brachii"],
      ["brachialis", "Brachialis", "Brachialis, under the biceps"],
    ]],
    ["triceps", "Triceps", [
      ["triceps-long", "Triceps long head", "Triceps, long head"],
      ["triceps-lateral", "Triceps outer heads", "Triceps, lateral and medial heads"],
    ]],
    ["forearms", "Forearms", [
      ["forearm-flexors", "Forearm flexors", "Wrist and finger flexors"],
      ["forearm-extensors", "Forearm extensors", "Wrist extensors and brachioradialis"],
    ]],
  ]],
  ["core", "Core", [
    ["abs", "Abs", [
      ["abs-upper", "Upper abs", "Rectus abdominis, upper"],
      ["abs-lower", "Lower abs", "Rectus abdominis, lower"],
    ]],
    ["obliques", "Obliques", [["obliques", "Obliques", "External obliques"]]],
  ]],
  ["glutes", "Glutes", [["glutes", "Glutes", [
    ["glute-max", "Glute max", "Gluteus maximus"],
    ["glute-med", "Glute med", "Gluteus medius"],
  ]]]],
  ["legs", "Legs", [
    ["quads", "Quads", [
      ["quad-rf", "Rectus femoris", "Rectus femoris, the middle quad"],
      ["quad-vl", "Outer quad", "Vastus lateralis"],
      ["quad-vm", "Inner quad", "Vastus medialis, the teardrop"],
    ]],
    ["hamstrings", "Hamstrings", [
      ["ham-bf", "Outer hamstring", "Biceps femoris"],
      ["ham-semi", "Inner hamstrings", "Semitendinosus and semimembranosus"],
    ]],
    ["adductors", "Adductors", [["adductors", "Adductors", "Inner thigh"]]],
    ["hip-flexors", "Hip flexors", [["hip-flexors", "Hip flexors", "Iliopsoas and TFL"]]],
    ["calves", "Calves", [
      ["calf-gastroc", "Gastrocnemius", "Upper calf, worked with straight knees"],
      ["calf-soleus", "Soleus", "Lower calf, worked with bent knees"],
    ]],
    ["tibialis", "Tibialis", [["tibialis", "Tibialis", "Tibialis anterior, front of the shin"]]],
  ]],
  ["neck", "Neck", [["neck", "Neck", [["neck-scm", "Neck", "Sternocleidomastoid"]]]]],
];

export const REGIONS: Region[] = [];
export const GROUPS: Group[] = [];
export const MUSCLES: Muscle[] = [];
for (const [rid, rname, groups] of TREE) {
  REGIONS.push({ id: rid, name: rname, groups: groups.map((g) => g[0]) });
  for (const [gid, gname, muscles] of groups) {
    GROUPS.push({ id: gid, name: gname, region: rid, muscles: muscles.map((m) => m[0]) });
    for (const [mid, name, full] of muscles) MUSCLES.push({ id: mid, name, full, group: gid, region: rid });
  }
}

export const MUSCLE = Object.fromEntries(MUSCLES.map((m) => [m.id, m])) as Record<string, Muscle>;
export const GROUP = Object.fromEntries(GROUPS.map((g) => [g.id, g])) as Record<string, Group>;
export const REGION = Object.fromEntries(REGIONS.map((r) => [r.id, r])) as Record<string, Region>;

/** "muscle", "group" or "region". Some ids are both a group and a muscle (lats, biceps): the muscle wins. */
export function kindOf(id: string): "muscle" | "group" | "region" | null {
  return MUSCLE[id] ? "muscle" : GROUP[id] ? "group" : REGION[id] ? "region" : null;
}

/** The muscles an id stands for. Group ids are checked first, so "biceps" as a group means biceps + brachialis. */
export function musclesIn(id: string, as?: "muscle" | "group" | "region"): string[] {
  const k = as ?? (GROUP[id] ? "group" : kindOf(id));
  if (k === "group") return GROUP[id]?.muscles ?? [];
  if (k === "region") return (REGION[id]?.groups ?? []).flatMap((g) => GROUP[g].muscles);
  return MUSCLE[id] ? [id] : [];
}

/** Short name for a muscle id; falls back to the id. */
export const muscleName = (id: string) => MUSCLE[id]?.name ?? id;

/** Distinct gym groups for a list of muscles, in catalogue order. */
export function groupsOf(muscles: string[]): Group[] {
  const set = new Set(muscles.map((m) => MUSCLE[m]?.group).filter(Boolean));
  return GROUPS.filter((g) => set.has(g.id));
}
