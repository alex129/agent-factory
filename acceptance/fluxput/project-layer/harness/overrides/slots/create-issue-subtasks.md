If scope is "both", also suggest creating subtasks:

```
This issue has both frontend and backend scope. Want me to create subtasks?
  - [Backend] subtask assigned to Alejandro
  - [Frontend] subtask assigned to Victor
```

If the user wants subtasks, create them as sub-issues with:
- `parentId`: the main issue ID
- Backend subtask: label "Backend", assignee "Alejandro"
- Frontend subtask: label "Frontend", assignee "Victor", `blockedBy`: backend subtask ID