/* The Discord window, with the chat taken out.

   Upstream embeds WidgetBot, which is a frame served by widgetbot.io and a
   socket to Discord. Neither can be hosted here, so the window keeps its
   place in the taskbar and says what it is instead of loading a stranger's
   page. Nothing in this file makes a request.

   It replaces src/containers/applications/apps/discord.jsx wholesale. */
import React from "react";
import { useSelector } from "react-redux";
import { ToolBar } from "../../../utils/general";

export const DScord = () => {
  const wnapp = useSelector((state) => state.apps.discord);

  return (
    <div
      className="discordWn floatTab dpShad"
      data-size={wnapp.size}
      data-max={wnapp.max}
      style={{
        ...(wnapp.size == "cstm" ? wnapp.dim : null),
        zIndex: wnapp.z,
      }}
      data-hide={wnapp.hide}
      id={wnapp.icon + "App"}
    >
      <ToolBar
        app={wnapp.action}
        icon={wnapp.icon}
        size={wnapp.size}
        name="Discord"
        bg="#282a2f"
        invert
      />
      <div className="windowScreen flex flex-col" data-dock="true">
        <div
          className="restWindow flex-grow flex flex-col items-center justify-center"
          style={{ background: "#36393f", color: "#dcddde", padding: "0 40px" }}
        >
          <div style={{ fontSize: "20px", fontWeight: 600 }}>
            No chat in this copy
          </div>
          <div
            style={{
              fontSize: "13px",
              lineHeight: 1.6,
              marginTop: "10px",
              maxWidth: "460px",
              textAlign: "center",
              color: "#b9bbbe",
            }}
          >
            The desktop you are looking at is served whole from this site.
            Discord is somebody else's server, so the window that used to
            embed it is empty on purpose. Everything else here still works.
          </div>
        </div>
      </div>
    </div>
  );
};
