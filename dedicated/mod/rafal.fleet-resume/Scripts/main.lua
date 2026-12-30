local log = require("Log")
log.start("fleet-resume", function() require("Checkpoint").start(log.note) end)
