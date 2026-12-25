/** @type {import('next').NextConfig} */

const nextConfig = {
    // A second dev server needs its own folder, or the two overwrite each other
    distDir: process.env.NEXT_DIST_DIR ?? ".next",
    experimental: {
        // Next traces the whole WRCC archive through the shared day loader, even for APIs that never read it.
        outputFileTracingExcludes: {
            '/api/{history,monitors,timeline}': ['./app/lib/sample_data/**'],
        },
        // The WRCC summaries are read from disk, so they have to be deployed with the routes
        outputFileTracingIncludes: {
            '/api/day/[[]date[]]': ['./app/lib/sample_data/**'],
            '/api/hours/[[]id[]]': ['./app/lib/sample_data/**'],
        },
    },
    async redirects() {
        return [
            // Everything is one page now. Old links open the matching view. /smoke/[stationId] has a route of its own.
            { source: '/summary', destination: '/', permanent: true },
            { source: '/smoke', destination: '/', permanent: true },
            { source: '/around', destination: '/', permanent: true },
            { source: '/fetch', destination: '/?panel=data', permanent: true },
            { source: '/fetch/smoke', destination: '/?panel=data', permanent: true },
            { source: '/about', destination: '/?panel=about', permanent: true },
            { source: '/ai', destination: '/', permanent: false },
        ];
    },
};

export default nextConfig;
