from pathlib import Path

from app.config import repo_root_env_file


def test_finds_root_env_in_a_checkout(tmp_path: Path) -> None:
    module = tmp_path / "services" / "ai-engine" / "app" / "config.py"
    assert repo_root_env_file(module) == tmp_path / ".env"


def test_shallow_container_layout_has_no_env_file() -> None:
    # Container image layout: /srv/app/config.py. Must not raise.
    module = Path(Path.cwd().anchor) / "srv" / "app" / "config.py"
    assert repo_root_env_file(module) is None
