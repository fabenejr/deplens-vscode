# Plan and apply a change safely

**Plan a Change…** simulates an update, a removal, a replacement or aligning drifting versions, and shows before anything is written:

- the diff of every manifest it would rewrite,
- the versions that change in the lockfile,
- the problems it fixes or introduces.

**Apply Planned Change…** asks first, then creates a branch and commits the change there with your git hooks. Packages are not installed: run the command it gives you, then your tests. **Discard Plan** forgets it.

Every problem in the Problems view has a plan button inline.
