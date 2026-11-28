UUID = dynamic-island@abazic
SCHEMA = org.gnome.shell.extensions.dynamic-island

.PHONY: install schemas clean

schemas:
	glib-compile-schemas schemas/

install: schemas
	mkdir -p "$(HOME)/.local/share/gnome-shell/extensions/$(UUID)"
	cp -r extension.js prefs.js metadata.json stylesheet.css src schemas "$(HOME)/.local/share/gnome-shell/extensions/$(UUID)/"
	glib-compile-schemas --strict "$(HOME)/.local/share/gnome-shell/extensions/$(UUID)/schemas"
	@echo "Installed $(UUID). Restart GNOME Shell or log out/in, then enable it."

clean:
	rm -f schemas/gschemas.compiled
