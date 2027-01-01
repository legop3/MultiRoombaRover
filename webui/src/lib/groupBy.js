// Groups items by one property. Object.groupBy is avoided because the wall
// displays run older browsers that do not have it.
export function groupBy(items, key) {
  return items.reduce((groups, item) => {
    (groups[item[key]] ??= []).push(item);
    return groups;
  }, {});
}
