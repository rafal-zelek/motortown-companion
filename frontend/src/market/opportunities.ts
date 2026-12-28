import { label, recipeItems, type Node, type network } from "./economy";

function recipes(site: Node, dedicated: boolean) {
  if (!dedicated) return site.ref?.recipes ?? [];
  return (site.raw.Entity?.configs ?? []).map(config => ({
    a: config.inputs,
    b: Object.fromEntries(recipeItems(config.outputs, config.outputTypes).map(item => [item.key, item.qty])),
  }));
}

// A missing inventory entry means unknown. Only an observed quantity below
// the recipe requirement can establish a shortage for one batch.
export function opportunities(data: ReturnType<typeof network>, dedicated: boolean) {
  const sites = [...data.nodes.values()];
  const bySite = new Map(sites.map(site => [site.id, recipes(site, dedicated)]));
  return sites
    .flatMap((site) =>
      (bySite.get(site.id) ?? []).flatMap((recipe, index) => {
        const missing = Object.entries(recipe.a).flatMap(([key, required]) => {
          const qty = site.raw.In?.[key];
          if (qty === undefined || qty >= required) return [];
          const deliveries = data.links.filter(
            (l) => l.to.hub === site.id && l.key === key,
          );
          const producers = deliveries.length
            ? []
            : sites.filter(
                (s) =>
                  s.id !== site.id && (!dedicated || data.allowed?.allows(s.id,site.id,key)) && bySite.get(s.id)?.some((r) => r.b[key] > 0),
              );
          return [
            {
              key,
              qty,
              required,
              capacity: site.raw.InputCap[key] || site.ref?.inputs[key],
              deliveries,
              producers,
            },
          ];
        });
        if (!missing.length) return [];
        const output = Object.entries(recipe.b)
          .map(([k, n]) => n + " × " + label(k))
          .join(" + ");
        return [
          {
            site,
            id: site.id + "/" + index,
            output,
            missing,
            covered: missing.filter((m) => m.deliveries.length).length,
          },
        ];
      }),
    )
    .sort(
      (a, b) =>
        b.covered / b.missing.length - a.covered / a.missing.length ||
        b.covered - a.covered,
    );
}
export type Opportunity = ReturnType<typeof opportunities>[number];
