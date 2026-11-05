## Restore mode

For each red file and blob id the prompt lists: print the recorded red content with `git cat-file -p <blob-id>`, write it back over the file with your file-write tool, byte for byte, and confirm that `git hash-object <file>` now prints that blob id. A file whose hash still differs after the write is reported and your reply is `blocked`. Restore only the listed files and write no test. Report: `openspec/progress/tests_{change}[_{issue-id}]_restore[_{env}].md`, with each file you restored under `### Restored files`.
