import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // neo4j-local uses native Node.js modules (child_process, net, fs)
  // that must not be bundled for the browser
  serverExternalPackages: ["@johnymontana/neo4j-local"],
};

export default nextConfig;
