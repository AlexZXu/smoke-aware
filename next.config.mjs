/** @type {import('next').NextConfig} */

const nextConfig = {
    experimental: {
        // The WRCC summaries are read from disk, so they have to be deployed with the routes
        outputFileTracingIncludes: {
            '/api/day-summaries': ['./app/lib/sample_data/**'],
            '/api/hourly/[[]stationId[]]': ['./app/lib/sample_data/**'],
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
