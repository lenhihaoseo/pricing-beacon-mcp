import { handleRequest } from "../src/index.js";

export const GET = (request) => handleRequest(request, "/mcp.json");
export const OPTIONS = (request) => handleRequest(request, "/mcp.json");
