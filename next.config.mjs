/** @type {import('next').NextConfig} */

const nextConfig = {
    httpAgentOptions: {

    },
    async redirects() {
        return [
            // The daily summary now lives at the root; keep old links working.
            { source: '/summary', destination: '/', permanent: true },
        ];
    },
};

export default nextConfig;
