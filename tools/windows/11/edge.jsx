/* The browser, rewritten to reach this site and nowhere else.

   Upstream's Edge is a frame pointed at Google, Bing, YouTube and the
   author's own sites, with a note apologising when one of them refuses to
   be framed. Every one of those is a request leaving this origin, which is
   the one thing /windows/ promises never to do. So the address bar keeps
   its shape and the frame keeps working; what it can reach is this site.

   It replaces src/containers/applications/apps/edge.jsx wholesale.
   tools/fetch-windows.mjs checks the sha256 of the file being replaced, so
   a version of win11React that has moved on stops the fetch. */
import React, { useState, useEffect } from "react";
import { useSelector, useDispatch } from "react-redux";
import { Icon, ToolBar, LazyComponent } from "../../../utils/general";

const HOME = "/";

/* the shelf, and the only addresses the bar will accept */
const marks = [
  { url: "/", name: "Home" },
  { url: "/games/", name: "Games" },
  { url: "/tools/", name: "Tools" },
  { url: "/console/", name: "Console" },
  { url: "/os/", name: "The machines" },
  { url: "/arcade/", name: "Arcade" },
  { url: "/asmr/", name: "ASMR" },
];

/* A path on this site, or nothing. A bare word becomes a path, a full url is
   taken only if it is this origin, and anything else is refused rather than
   quietly sent somewhere. */
function samesite(str) {
  var s = (str || "").trim();
  if (!s) { return null; }
  try {
    var u = new URL(s, window.location.origin);
    return u.origin === window.location.origin ? u.pathname + u.search + u.hash : null;
  } catch (e) {
    return null;
  }
}

export const EdgeMenu = () => {
  const wnapp = useSelector((state) => state.apps.edge);
  const [url, setUrl] = useState(HOME);
  const [typed, setTyped] = useState(HOME);
  const [refused, setRefused] = useState(null);
  const [back, setBack] = useState([]);
  const [fwd, setFwd] = useState([]);
  const [nonce, setNonce] = useState(0);
  const dispatch = useDispatch();

  const go = (next) => {
    if (!next || next === url) { return; }
    setBack(back.concat([url]));
    setFwd([]);
    setUrl(next);
    setTyped(next);
    setRefused(null);
  };

  const action = (e) => {
    var x = e.currentTarget ? e.currentTarget.dataset.payload : null;

    if (x == 0) { setNonce(nonce + 1); }
    else if (x == 1) { go(HOME); }
    else if (x == 3) {
      if (e.key !== "Enter") { return; }
      var next = samesite(e.target.value);
      if (next) { go(next); }
      else { setRefused(e.target.value); }
    } else if (x == 4) {
      if (!back.length) { return; }
      setFwd([url].concat(fwd));
      setUrl(back[back.length - 1]);
      setTyped(back[back.length - 1]);
      setBack(back.slice(0, -1));
    } else if (x == 5) {
      if (!fwd.length) { return; }
      setBack(back.concat([url]));
      setUrl(fwd[0]);
      setTyped(fwd[0]);
      setFwd(fwd.slice(1));
    } else if (x == 6) {
      go(e.currentTarget.dataset.url);
    }
  };

  const typing = (e) => setTyped(e.target.value);

  useEffect(() => {
    if (wnapp.url) {
      var next = samesite(wnapp.url);
      dispatch({ type: "EDGELINK" });
      if (next) { go(next); }
    }
  });

  return (
    <div
      className="edgeBrowser floatTab dpShad"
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
        name="Browser"
        float
      />
      <div className="windowScreen flex flex-col">
        <div className="overTool flex">
          <Icon src={wnapp.icon} width={14} margin="0 6px" />
          <div className="btab">
            <div>{url}</div>
            <Icon
              fafa="faTimes"
              click={wnapp.action}
              payload="close"
              width={10}
            />
          </div>
        </div>
        <div className="restWindow flex-grow flex flex-col">
          <div className="addressBar w-full h-10 flex items-center">
            <Icon
              className="edgenavicon"
              src="left"
              onClick={action}
              payload={4}
              width={14}
              ui
              margin="0 8px"
            />
            <Icon
              className="edgenavicon"
              src="right"
              onClick={action}
              payload={5}
              width={14}
              ui
              margin="0 8px"
            />
            <Icon
              fafa="faRedo"
              onClick={action}
              payload={0}
              width={14}
              margin="0 8px"
            />
            <Icon
              fafa="faHome"
              onClick={action}
              payload={1}
              width={18}
              margin="0 16px"
            />
            <div className="addCont relative flex items-center">
              <input
                className="w-full h-6 px-4"
                onKeyDown={action}
                onChange={typing}
                data-payload={3}
                value={typed}
                placeholder="A path on this site"
                type="text"
              />
            </div>
          </div>
          <div className="w-full bookbar py-2">
            <div className="flex">
              {marks.map((mark, i) => {
                return (
                  <div
                    key={i}
                    className="flex handcr items-center ml-2 mr-1 prtclk"
                    onClick={action}
                    data-payload={6}
                    data-url={mark.url}
                  >
                    <div className="text-xs">{mark.name}</div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="siteFrame flex-grow overflow-hidden">
            <LazyComponent show={!wnapp.hide}>
              <iframe
                key={nonce}
                src={url}
                id="isite"
                frameBorder="0"
                className="w-full h-full"
                title="site"
              ></iframe>
            </LazyComponent>

            <div
              className={`bg-blue-100 w-64 rounded dpShad p-2 absolute bottom-0 right-0 my-4 mx-12 transition-all ${
                refused ? "opacity-100" : "opacity-0 pointer-events-none"
              }`}
            >
              <div
                className="absolute bg-red-400 m-1 text-red-900 text-xs px-1 font-bold handcr top-0 right-0 rounded hover:bg-red-500"
                onClick={() => setRefused(null)}
              >
                x
              </div>
              <div className="text-gray-800 text-xs font-medium">
                This copy of Windows reaches this site and nothing else, so{" "}
                <b>{refused}</b> was not loaded. Everything here is served
                from the same place the desktop came from.
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
