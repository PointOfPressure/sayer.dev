import sys
p = sys.argv[1]
s = open(p, encoding="utf-8").read()
if "ev_mouse" in s:
    print("already patched"); sys.exit(0)

s = s.replace('#include "doomkeys.h"', '#include "doomkeys.h"\n#include "d_event.h"', 1)
s = s.replace("static unsigned int s_KeyQueueReadIndex = 0;",
              "static unsigned int s_KeyQueueReadIndex = 0;\nstatic int s_MouseButtons = 0;", 1)

old = """    else if (e.type == SDL_KEYUP)
    {
      addKeyToQueue(0, e.key.keysym.sym);
    }"""
new = """    else if (e.type == SDL_KEYUP)
    {
      addKeyToQueue(0, e.key.keysym.sym);
    }
    /* This backend shipped with no mouse handling at all, so the camera could
       only be turned with the keyboard. Doom itself has always understood
       ev_mouse; nothing was posting one. */
    else if (e.type == SDL_MOUSEMOTION)
    {
      event_t ev;
      ev.type = ev_mouse;
      ev.data1 = s_MouseButtons;
      ev.data2 = e.motion.xrel * 2;
      /* deliberately zero: vertical mouse movement driving you forwards and
         backwards is the behaviour everyone turns off first */
      ev.data3 = 0;
      D_PostEvent(&ev);
    }
    else if (e.type == SDL_MOUSEBUTTONDOWN || e.type == SDL_MOUSEBUTTONUP)
    {
      int bit = 0;
      if (e.button.button == SDL_BUTTON_LEFT)   { bit = 1; }
      if (e.button.button == SDL_BUTTON_RIGHT)  { bit = 2; }
      if (e.button.button == SDL_BUTTON_MIDDLE) { bit = 4; }
      if (e.type == SDL_MOUSEBUTTONDOWN)
      {
        s_MouseButtons |= bit;
        /* a click is the gesture the browser needs before it will hand over
           the pointer, and relative mode is what makes xrel mean anything */
        SDL_SetRelativeMouseMode(SDL_TRUE);
      }
      else
      {
        s_MouseButtons &= ~bit;
      }
      event_t ev;
      ev.type = ev_mouse;
      ev.data1 = s_MouseButtons;
      ev.data2 = 0;
      ev.data3 = 0;
      D_PostEvent(&ev);
    }"""
assert old in s, "event loop not found"
s = s.replace(old, new, 1)
open(p, "w", encoding="utf-8").write(s)
print("patched")
