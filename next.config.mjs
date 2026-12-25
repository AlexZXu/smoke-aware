/** @type {import('next').NextConfig} */

const nextConfig = {
    // A second dev server needs its own folder, or the two overwrite each other
    distDir: process.env.NEXT_DIST_DIR ?? ".next",
    experimental: {
        // The WRCC summaries are read from disk, so they have to be deployed with the routes
        outputFileTracingIncludes: {
            '/api/day-summaries': ['./app/lib/sample_data/**'],
            '/api/hourly/[[]stationId[]]': ['./app/lib/sample_data/**'],
            '/api/day/[[]date[]]': ['./app/lib/sample_data/**'],
            '/api/hours/[[]id[]]': ['./app/lib/sample_data/**'],
        },
    },
    async redirects() {
        return [
            // The daily summary now lives at the root; keep old links working.
            { source: '/summary', destination: '/', permanent: true },
        ];
    },
};

export default nextConfig;
