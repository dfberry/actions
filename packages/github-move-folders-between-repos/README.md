# GitHub Move Folders Between Repos

A Node.js tool to move specific files and folders from one GitHub repository to another, with optional git history preservation.

## Features

- 🎯 **Selective Migration** - Move only specific files/folders, not entire repos
- 📜 **History Preservation** - Optionally preserve git history using `git-filter-repo`
- 📦 **Snapshot Mode** - Or create clean snapshots without history
- 📂 **Subdirectory Support** - Relocate content to a subdirectory in the target repo
- 🔒 **Safe Operation** - Creates a new branch in target repo (no direct commits)

## Requirements

- **git** >= 2.30
- **Node.js** >= 16
- **GitHub PAT** with appropriate scope (see below)
- **git-filter-repo** (optional, only needed if `keepHistory: true`)
  - Install: `pip install git-filter-repo` or `brew install git-filter-repo`

## GitHub Personal Access Token (PAT)

### Required Permissions

**For Classic Tokens:**
- **`repo`** (Full control of private repositories) - for both private repos
- **`public_repo`** (Access public repositories) - if both repos are public

**For Fine-Grained Tokens (Beta):**
- **Contents**: Read and Write access (for both source and target repos)
- **Metadata**: Read access (automatically included)

### Creating a PAT

1. Go to GitHub → Settings → Developer settings → Personal access tokens
2. Choose "Tokens (classic)" or "Fine-grained tokens"
3. Click "Generate new token"
4. Select the appropriate scopes listed above
5. Generate and copy the token
6. Export it as an environment variable:
   ```bash
   export GH_PAT=ghp_your_token_here
   ```

## Installation

```bash
npm install
```

Or install globally:
```bash
npm install -g .
```

## Usage

### Using a Config File (Recommended)

1. Create a `config.json` file:
   ```json
   {
     "srcRepo": "org/source-repo",
     "targetRepo": "org/target-repo",
     "srcRef": "main",
     "keepHistory": true,
     "destSubdir": "",
     "paths": ["docs", "src/lib", "README.md", ".github/workflows"]
   }
   ```

2. Run the tool:
   ```bash
   export GH_PAT=ghp_your_token_here
   node gh-move-folders-between-repos.js --config ./config.json
   ```

### Using Command Line Arguments

```bash
node gh-move-folders-between-repos.js \
  --src-repo org/source-repo \
  --target-repo org/target-repo \
  --src-ref main \
  --keep-history true \
  --dest-subdir imported \
  --paths '["docs","src/lib","README.md",".github/workflows"]'
```

## Configuration Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `srcRepo` | string | *required* | Source repository (format: `owner/repo`) |
| `targetRepo` | string | *required* | Target repository (format: `owner/repo`) |
| `srcRef` | string | `"main"` | Branch/tag/commit to copy from |
| `keepHistory` | boolean | `true` | Preserve git history (requires git-filter-repo) |
| `destSubdir` | string | `""` | Optional subdirectory in target repo |
| `paths` | array | *required* | List of files/folders to move |

## How It Works

1. **Clones** the source repository to a temporary directory
2. **Extracts** only the specified paths:
   - If `keepHistory: true` - Uses `git-filter-repo` to rewrite history
   - If `keepHistory: false` - Creates a clean snapshot using `git archive`
3. **Relocates** content to subdirectory (if `destSubdir` is specified)
4. **Creates** a new branch with timestamp (e.g., `import/source-repo-20260105-143025`)
5. **Pushes** to the target repository
6. **Cleanup** - Automatically removes temporary files

## Example Workflows

### Move documentation to a docs repo (with history)
```json
{
  "srcRepo": "myorg/monorepo",
  "targetRepo": "myorg/documentation",
  "srcRef": "main",
  "keepHistory": true,
  "destSubdir": "",
  "paths": ["docs", "README.md"]
}
```

### Extract libraries to separate repo (snapshot only)
```json
{
  "srcRepo": "myorg/legacy-app",
  "targetRepo": "myorg/shared-libs",
  "srcRef": "main",
  "keepHistory": false,
  "destSubdir": "legacy",
  "paths": ["src/utils", "src/helpers"]
}
```

## After Running

1. The tool creates a new branch in the target repository
2. Open the provided GitHub URL to create a Pull Request
3. Review the changes before merging
4. The source repository remains unchanged

## Troubleshooting

**Error: "GH_PAT environment variable is not set"**
- Make sure you've exported the token: `export GH_PAT=your_token`

**Error: "Path 'xyz' not found in HEAD"**
- Check spelling and case sensitivity of the path
- Ensure the path exists in the specified branch (`srcRef`)

**Error: "Cannot access target repo"**
- Verify your PAT has the correct permissions
- Check that the target repo exists and you have write access

**Warning: "git-filter-repo not found"**
- The tool automatically falls back to snapshot mode
- Install git-filter-repo if you need history preservation

## License

MIT
