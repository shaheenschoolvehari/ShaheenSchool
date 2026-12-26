export type GeoFix = {
    latitude: number;
    longitude: number;
    accuracy: number | null;
    location_label: string;
    source: 'capacitor' | 'browser';
};

function isValidCoord(lat: number, lng: number) {
    return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
}

async function reverseLabel(lat: number, lng: number): Promise<string> {
    try {
        const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=16`,
            { headers: { Accept: 'application/json' } }
        );
        if (!res.ok) throw new Error('geocode failed');
        const data = await res.json();
        const label = data?.display_name || data?.name;
        if (label) return String(label);
    } catch {
        /* ignore */
    }
    return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
}

function nativeGeolocation() {
    if (typeof window === 'undefined') return null;
    const Cap = (window as any).Capacitor;
    if (!Cap) return null;
    const plugin = Cap.Plugins?.Geolocation;
    if (!plugin) return null;
    const isNative = typeof Cap.isNativePlatform === 'function' ? Cap.isNativePlatform() : Cap.getPlatform?.() !== 'web';
    if (!isNative) return null;
    return plugin;
}

async function fromCapacitor(): Promise<GeoFix | null> {
    const Geolocation = nativeGeolocation();
    if (!Geolocation) return null;
    try {
        let status = await Geolocation.checkPermissions();
        if (status.location !== 'granted' && status.coarseLocation !== 'granted') {
            status = await Geolocation.requestPermissions();
        }
        if (status.location !== 'granted' && status.coarseLocation !== 'granted') {
            throw new Error('LOCATION_DENIED');
        }
        const pos = await Geolocation.getCurrentPosition({
            enableHighAccuracy: true,
            timeout: 18000,
            maximumAge: 8000
        });
        const lat = Number(pos?.coords?.latitude);
        const lng = Number(pos?.coords?.longitude);
        if (!isValidCoord(lat, lng)) throw new Error('LOCATION_UNAVAILABLE');
        const accuracy = pos?.coords?.accuracy != null ? Number(pos.coords.accuracy) : null;
        const location_label = await reverseLabel(lat, lng);
        return { latitude: lat, longitude: lng, accuracy, location_label, source: 'capacitor' };
    } catch (err: any) {
        if (err?.message === 'LOCATION_DENIED' || err?.message === 'LOCATION_UNAVAILABLE') throw err;
        return null;
    }
}

function fromBrowser(): Promise<GeoFix> {
    return new Promise((resolve, reject) => {
        if (typeof navigator === 'undefined' || !navigator.geolocation) {
            reject(new Error('LOCATION_UNAVAILABLE'));
            return;
        }
        navigator.geolocation.getCurrentPosition(
            async (pos) => {
                const lat = Number(pos.coords.latitude);
                const lng = Number(pos.coords.longitude);
                if (!isValidCoord(lat, lng)) {
                    reject(new Error('LOCATION_UNAVAILABLE'));
                    return;
                }
                const accuracy = pos.coords.accuracy != null ? Number(pos.coords.accuracy) : null;
                const location_label = await reverseLabel(lat, lng);
                resolve({ latitude: lat, longitude: lng, accuracy, location_label, source: 'browser' });
            },
            (err) => {
                if (err?.code === 1) reject(new Error('LOCATION_DENIED'));
                else reject(new Error('LOCATION_UNAVAILABLE'));
            },
            { enableHighAccuracy: true, timeout: 18000, maximumAge: 8000 }
        );
    });
}

export function locationErrorMessage(code: string) {
    if (code === 'LOCATION_DENIED') {
        return 'Location permission is off. Enable GPS / location for this device and try again. QR attendance cannot be marked without location.';
    }
    return 'Location could not be captured. Turn on GPS, allow location access, then scan again. QR attendance cannot be marked without location.';
}

export async function captureScanLocation(): Promise<GeoFix> {
    const native = await fromCapacitor();
    if (native) return native;
    return fromBrowser();
}
