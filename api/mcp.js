import { handleRequest } from "../src/index.js";

export const GET = (request) => handleRequest(request, "/mcp");
export const POST = (request) => handleRequest(request, "/mcp");
export const OPTIONS = (request) => handleRequest(request, "/mcp");
