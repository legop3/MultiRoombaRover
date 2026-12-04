async function listMediaMtxItems(collection) {
  const items = [];
  let page = 0;
  let pageCount = 1;
  while (page < pageCount) {
    const response = await fetch(`http://127.0.0.1:9997/v3/${collection}/list?page=${page}`, { signal: AbortSignal.timeout(1500) });
    if (!response.ok) throw new Error('MediaMTX unavailable');
    const data = await response.json();
    items.push(...(data.items || []));
    pageCount = data.pageCount || 1;
    page += 1;
  }
  return items;
}

module.exports = listMediaMtxItems;
