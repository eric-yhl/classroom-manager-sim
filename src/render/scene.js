// 會動的東西（人物、往上突出的家具）依「底部 y」由上往下畫，前面的會蓋住後面的。
// 實體：{ y: 底部 y（像素）, z?: 同一 y 時的先後（預設 0）, draw(ctx) }

export function sortEntities(entities) {
  return entities
    .map((e, i) => ({ e, i }))
    .sort((a, b) => (a.e.y - b.e.y) || ((a.e.z ?? 0) - (b.e.z ?? 0)) || (a.i - b.i))
    .map(x => x.e);
}

export function drawEntities(ctx, entities) {
  for (const e of sortEntities(entities)) e.draw(ctx);
}
