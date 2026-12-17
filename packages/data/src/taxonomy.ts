import type { Taxon } from "./types";

const CLASS_TO_TAXON: Record<string, Taxon> = {
  Mammalia: "mammal",
  Aves: "bird",
  Reptilia: "reptile",
  Squamata: "reptile",
  Testudines: "reptile",
  Crocodylia: "reptile",
  Crocodilia: "reptile",
  Rhynchocephalia: "reptile",
  Amphibia: "amphibian",
  Actinopterygii: "fish",
  Actinopteri: "fish",
  Chondrichthyes: "fish",
  Elasmobranchii: "fish",
  Holocephali: "fish",
  Cladistia: "fish",
  Myxini: "fish",
  Petromyzontida: "fish",
  Sarcopterygii: "fish",
  Coelacanthi: "fish",
  Dipneusti: "fish",
};

// GBIF sometimes returns an order in the class slot for incomplete backbones.
const ORDER_TO_TAXON: Record<string, Taxon> = {
  Testudines: "reptile",
  Squamata: "reptile",
  Crocodilia: "reptile",
  Crocodylia: "reptile",
  Rhynchocephalia: "reptile",
  Anura: "amphibian",
  Caudata: "amphibian",
  Gymnophiona: "amphibian",
};

export function taxonForClass(
  className: string | null,
  orderName: string | null = null,
  fallback: Taxon = "other",
): Taxon {
  if (className) return CLASS_TO_TAXON[className] ?? fallback;
  if (orderName) return ORDER_TO_TAXON[orderName] ?? fallback;
  return fallback;
}
