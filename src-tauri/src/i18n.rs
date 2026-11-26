//! The few strings the Rust side shows itself (tray menu, tooltip).
//! Everything inside the window is translated by the frontend (`src/i18n`).

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Locale {
    #[default]
    En,
    Fr,
}

impl Locale {
    /// Unknown or missing values fall back to English.
    pub fn parse(value: &str) -> Self {
        match value.trim().to_ascii_lowercase().as_str() {
            "fr" => Locale::Fr,
            _ => Locale::En,
        }
    }

    pub fn code(self) -> &'static str {
        match self {
            Locale::En => "en",
            Locale::Fr => "fr",
        }
    }
}

pub struct TrayLabels {
    pub open: &'static str,
    pub mcp: &'static str,
    pub quit: &'static str,
}

pub fn tray_labels(locale: Locale) -> TrayLabels {
    match locale {
        Locale::En => TrayLabels { open: "Open vity", mcp: "MCP", quit: "Quit" },
        Locale::Fr => TrayLabels { open: "Ouvrir vity", mcp: "MCP", quit: "Quitter" },
    }
}

/// "Alt+Space" -> "Alt + Space" / "Alt + Espace".
pub fn shortcut_label(shortcut: &str, locale: Locale) -> String {
    shortcut
        .split('+')
        .map(|k| match (k.trim(), locale) {
            ("Space", Locale::Fr) => "Espace",
            ("Shift", Locale::Fr) => "Maj",
            ("CommandOrControl" | "Control" | "Ctrl", _) => "Ctrl",
            (other, _) => other,
        })
        .collect::<Vec<_>>()
        .join(" + ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_falls_back_to_english() {
        assert_eq!(Locale::parse("fr"), Locale::Fr);
        assert_eq!(Locale::parse(" FR "), Locale::Fr);
        assert_eq!(Locale::parse("de"), Locale::En);
        assert_eq!(Locale::parse(""), Locale::En);
    }

    #[test]
    fn shortcut_label_is_localized() {
        assert_eq!(shortcut_label("Alt+Space", Locale::En), "Alt + Space");
        assert_eq!(shortcut_label("Alt+Space", Locale::Fr), "Alt + Espace");
        assert_eq!(shortcut_label("CommandOrControl+Shift+K", Locale::Fr), "Ctrl + Maj + K");
    }
}
