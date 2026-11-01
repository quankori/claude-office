// Create the read-only MongoDB user "ai_readonly" for the db-reader subagent (through mongodb-mcp-server --readOnly).
//
// Run it as a user that may manage users (userAdminAnyDatabase, or root):
//   AI_PASSWORD='<password>' AI_DATABASES='app,billing' mongosh "<admin-uri>" --file scripts/db/readonly-user.js
// The user lives in the admin database, so its URI needs ?authSource=admin. Safe to run again: it resets the password
// and replaces the roles. On MongoDB Atlas, create the user in the Atlas UI instead (Database Access, built-in role
// "read" on each database).
//
// The built-in "read" role allows find/aggregate/count/listCollections/listIndexes/collStats only: no insert, update,
// delete, $out or $merge. The other two layers are mongodb-mcp-server --readOnly and the .claude/hooks/guard-db.sh hook.

const user = "ai_readonly";
const pwd = process.env.AI_PASSWORD || "";
const databases = (process.env.AI_DATABASES || "")
  .split(",")
  .map((name) => name.trim())
  .filter(Boolean);

if (!pwd || databases.length === 0) {
  print("Missing input: set AI_PASSWORD and AI_DATABASES (comma-separated database names).");
  quit(1);
}

const roles = databases.map((name) => ({ role: "read", db: name }));
const admin = db.getSiblingDB("admin");

if (admin.getUser(user)) {
  admin.updateUser(user, { pwd, roles });
} else {
  admin.createUser({ user, pwd, roles });
}

print(`User ${user}:`);
printjson(admin.getUser(user));
