import { handleRequest } from "../src/index.js";

export const GET = (request) => handleRequest(request, "/api/rate-cards");
export const OPTIONS = (request) => handleRequest(request, "/api/rate-cards");
