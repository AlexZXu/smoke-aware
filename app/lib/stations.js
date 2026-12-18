// Monitors in menu order, labelled with their state when it is known
export function byStateAndName(stations) {
    return stations
        .map((station) => ({ ...station, label: station.state ? `${station.state}: ${station.name}` : station.name }))
        .sort((a, b) => a.label.localeCompare(b.label))
}
