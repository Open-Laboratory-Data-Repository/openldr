# Host setup for the computer-use runs (operator, once)

Two checks, done by the operator before the runs. They are the same for both testers, so they are
host preparation, not help during a run. Anything that needs the administrator password is typed by
the operator.

## 1. The virtual screen

The desktop app runs on an invisible second screen, so the testers never touch your own desktop.

```sh
sudo apt install xvfb fluxbox stalonetray imagemagick xdotool
```

Check it (no password needed):

```sh
docs/testing/vscreen/vscreen start && docs/testing/vscreen/vscreen shot && docs/testing/vscreen/vscreen stop
```

It prints the path of a screenshot of an empty screen.

## 2. The desktop app's sandbox profile

On this Ubuntu, the desktop app needs a small AppArmor profile, and the installer uses `sudo` only to
add it. When the profile is already there with the same content, the installer skips that step and
asks for no password (`install/desktop.sh`, the `cmp -s` check before the `sudo` lines). This
computer already has it, from an earlier desktop install. Check it (no password needed):

```sh
printf '%s\n' 'abi <abi/4.0>,' 'include <tunables/global>' '' 'profile openldr-desktop-1000 "/home/fredrick/.local/share/openldr-desktop/openldr-desktop" flags=(unconfined) {' '  userns,' '' '  include if exists <local/openldr-desktop-1000>' '}' | cmp - /etc/apparmor.d/openldr-desktop-1000 && echo "profile in place"
```

If it says anything other than `profile in place`, install it once (asks for your password):

```sh
printf '%s\n' 'abi <abi/4.0>,' 'include <tunables/global>' '' 'profile openldr-desktop-1000 "/home/fredrick/.local/share/openldr-desktop/openldr-desktop" flags=(unconfined) {' '  userns,' '' '  include if exists <local/openldr-desktop-1000>' '}' > /tmp/openldr-desktop-1000 && sudo apparmor_parser -r /tmp/openldr-desktop-1000 && sudo install -m 0644 /tmp/openldr-desktop-1000 /etc/apparmor.d/openldr-desktop-1000 && rm /tmp/openldr-desktop-1000
```

This is the same profile the installer would add on its first run. A sudo rule does not work here:
this computer's `sudo` refuses wildcards in command arguments, and the installer's temporary file
has a random name.

## 3. The testers' browser

A new install has a self-signed certificate. The app's built-in browser lets no tool go past its
warning, so the first Claude run stopped at A3 (2026-12-03). The testers use `cu-browser`
instead. It is a headless browser that goes past certificate errors itself and reaches only this
computer on the test ports. The comments at the top of `cu-browser` explain why that is safe.

Register it once, for both testers (no password needed):

```sh
claude mcp add --scope local cu-browser -- "$PWD/docs/testing/vscreen/cu-browser"
```

```sh
claude mcp add --scope local cu-browser-2 -- "$PWD/docs/testing/vscreen/cu-browser" 2
```

For Codex, add this to `~/.codex/config.toml`, with the checkout's full path:

```toml
[mcp_servers.cu_browser]
command = "<checkout>/docs/testing/vscreen/cu-browser"
startup_timeout_sec = 120

[mcp_servers.cu_browser_2]
command = "<checkout>/docs/testing/vscreen/cu-browser"
args = ["2"]
startup_timeout_sec = 120
```

Check it: `claude mcp list` and `codex mcp list` both list the two browsers. This computer had
both registered on 2026-12-03.

## 4. The Rust tool chain (rows Y3 and Y5)

Y3 builds the plugin the scaffold makes, and Y5 signs a pack. Both need Rust with the WebAssembly
target the plugins use. Check it (no password needed):

```sh
cargo --version && rustup target list --installed | grep wasm32-wasip1
```

If either is missing, install Rust from https://rustup.rs and run
`rustup target add wasm32-wasip1`. This computer had both on 2026-12-04.

## Not covered

- Serial ports: no published plugin asks for a serial port, so nothing can open the port chooser.
- Windows and macOS: every run is on this Linux computer.
