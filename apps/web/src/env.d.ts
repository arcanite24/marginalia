/// <reference types="astro/client" />

declare namespace App {
  interface Locals {
    runtime?: {
      env?: {
        DB?: import("./lib/cloudflare.ts").D1DatabaseLike;
      };
    };
  }
}
