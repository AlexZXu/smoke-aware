// Search can still show places if the monitor list is unavailable.
export async function fetcher(url, { signal, fallback } = {}) {
    const res = await fetch(url, { signal })
    if (res.ok) return res.json()
    if (fallback !== undefined) return fallback
    throw new Error(`${url} returned ${res.status}`)
}
