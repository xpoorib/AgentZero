/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["@prisma/client", "typescript"],
  images: { remotePatterns: [] }
};
export default nextConfig;
