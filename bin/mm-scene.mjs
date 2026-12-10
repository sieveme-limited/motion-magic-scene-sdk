#!/usr/bin/env node
// mm-scene: make, check, preview and pack scenes. `mm-scene help` lists the commands; the CLI itself is lib/cli.mjs.
// Written so any Node since 14 reads it: an older Node is told which it needs, not shown a syntax error from the CLI.
var MIN_NODE = 22; // package.json's engines (the SDK test holds them equal)
if (Number(process.versions.node.split(".")[0]) < MIN_NODE) {
  console.error("mm-scene needs Node " + MIN_NODE + " or later, and this is Node " + process.versions.node + "; install Node 22 or 24 (the SDK's README, Install).");
  process.exit(1);
} else {
  import("../lib/cli.mjs").then(function (cli) { return cli.main(process.argv.slice(2)); });
}
