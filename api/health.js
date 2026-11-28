import { handleRequest } from "../src/index.js";

export const GET = (request) => handleRequest(request, "/health");
export const OPTIONS = (request) => handleRequest(request, "/health");
