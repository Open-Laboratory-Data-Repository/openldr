# Host setup for the computer-use runs (operator, once)

Two steps, done by the operator before the runs. They are the same for both testers, so they are
host preparation, not help during a run. Both need the administrator password, which only the
operator types.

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

## 2. Let the desktop installer set up its sandbox without a password

On this Ubuntu, the desktop installer uses `sudo` for exactly four commands, to install and remove
a small AppArmor profile (`install/desktop.sh` lines 159, 162, 423 and 424). This rule allows those
four for your user and nothing else:

```sh
sudo visudo -f /etc/sudoers.d/openldr-cu-test
```

Put these lines in the file, save and close:

```
fredrick ALL=(root) NOPASSWD: /usr/sbin/apparmor_parser -r /tmp/openldr-desktop-profile.*
fredrick ALL=(root) NOPASSWD: /usr/bin/install -m 0644 /tmp/openldr-desktop-profile.* /etc/apparmor.d/openldr-desktop-1000
fredrick ALL=(root) NOPASSWD: /usr/sbin/apparmor_parser -R /etc/apparmor.d/openldr-desktop-1000
fredrick ALL=(root) NOPASSWD: /usr/bin/rm -f /etc/apparmor.d/openldr-desktop-1000
```

`visudo` checks the file before saving, so a typo cannot lock you out of `sudo`.

What this loosens: without your password, your user can load an AppArmor profile from a file named
`/tmp/openldr-desktop-profile.*`. A program running as you could use that to give itself more room
than the system's sandbox rule allows. Nothing else changes. Remove the rule after the runs:

```sh
sudo rm /etc/sudoers.d/openldr-cu-test
```

## Not covered

- Serial ports: no published plugin asks for a serial port, so nothing can open the port chooser.
- Windows and macOS: every run is on this Linux computer.
