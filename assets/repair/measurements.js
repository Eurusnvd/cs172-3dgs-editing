window.roomChecks = {
  "protocol": {
    "metric": "Count of full-frame pixels with rendered opacity < 0.5. Each pixel counts once per virtual view.",
    "side_angles_degrees": [
      -22,
      -10,
      10,
      22
    ],
    "front_view_excluded": true,
    "pivot": "median original Gaussian depth",
    "max_render_dimension": 768,
    "threshold": 0.5,
    "source": "Initial SHARP scene",
    "final": "Original scene with object and background additions",
    "background_views_degrees": {
      "dorm": [
        -26,
        26
      ],
      "sunroom": [
        -16,
        16
      ],
      "bedroom": [
        -16,
        16
      ]
    },
    "limitation": "These views measure coverage. There are no independent reference photographs at these poses.",
    "objects": "Original scene with accepted object surfaces, before background repair"
  },
  "rooms": {
    "bedroom": {
      "width": 576,
      "height": 768,
      "source_count": 1179648,
      "final_count": 1644437,
      "original_prefix_unchanged": true,
      "views": {
        "0": {
          "source": 0,
          "final": 0,
          "new_gaps": 0,
          "rgb_mae_on_original_opaque_pixels_pct": 0.0470784800706548,
          "objects": 0
        },
        "-10": {
          "source": 0,
          "final": 0,
          "new_gaps": 0,
          "rgb_mae_on_original_opaque_pixels_pct": 0.047168746010397,
          "objects": 0
        },
        "10": {
          "source": 24,
          "final": 0,
          "new_gaps": 0,
          "rgb_mae_on_original_opaque_pixels_pct": 0.04978740765682889,
          "objects": 24
        },
        "-22": {
          "source": 18199,
          "final": 15453,
          "new_gaps": 0,
          "rgb_mae_on_original_opaque_pixels_pct": 0.06551985598487449,
          "objects": 18199
        },
        "22": {
          "source": 6746,
          "final": 4891,
          "new_gaps": 0,
          "rgb_mae_on_original_opaque_pixels_pct": 0.05173433470915094,
          "objects": 6746
        }
      },
      "side_view_sum": {
        "source": 24969,
        "final": 20344,
        "reduction_pct": 18.522968480916337,
        "objects": 24969
      },
      "candidate_checks": {
        "lamp": {
          "decision": "accepted",
          "iou": 0.8168373151308305,
          "matches": 1856,
          "normalized_depth_error": 0.05100775526052837,
          "reasons": [],
          "added": 107346
        },
        "panda": {
          "decision": "accepted",
          "iou": 0.8729725389433114,
          "matches": 2285,
          "normalized_depth_error": 0.12006885735216924,
          "reasons": [],
          "added": 161958
        },
        "donut": {
          "decision": "rejected",
          "iou": 0.8524385160483535,
          "matches": 4387,
          "normalized_depth_error": 0.2160411000711988,
          "reasons": [
            "depth"
          ],
          "added": 0
        },
        "flower": {
          "decision": "accepted",
          "iou": 0.8677817602548785,
          "matches": 3627,
          "normalized_depth_error": 0.09309152461323834,
          "reasons": [],
          "added": 191985
        }
      },
      "objects_count": 1640937
    },
    "sunroom": {
      "width": 624,
      "height": 768,
      "source_count": 1179648,
      "final_count": 1360195,
      "original_prefix_unchanged": true,
      "views": {
        "0": {
          "source": 0,
          "final": 0,
          "new_gaps": 0,
          "rgb_mae_on_original_opaque_pixels_pct": 0.027580075833752306,
          "objects": 0
        },
        "-10": {
          "source": 86,
          "final": 0,
          "new_gaps": 0,
          "rgb_mae_on_original_opaque_pixels_pct": 0.052987362671129565,
          "objects": 86
        },
        "10": {
          "source": 92,
          "final": 0,
          "new_gaps": 0,
          "rgb_mae_on_original_opaque_pixels_pct": 0.04614235921602538,
          "objects": 92
        },
        "-22": {
          "source": 9744,
          "final": 7603,
          "new_gaps": 0,
          "rgb_mae_on_original_opaque_pixels_pct": 0.09685292039857629,
          "objects": 9744
        },
        "22": {
          "source": 7168,
          "final": 6086,
          "new_gaps": 0,
          "rgb_mae_on_original_opaque_pixels_pct": 0.06310052108217731,
          "objects": 7154
        }
      },
      "side_view_sum": {
        "source": 17090,
        "final": 13689,
        "reduction_pct": 19.900526623756587,
        "objects": 17076
      },
      "stool_fit": {
        "iou": 0.8057527082555099,
        "added": 176359,
        "decision": "accepted",
        "normalized_depth_error": 0.027415011224820145
      },
      "objects_count": 1356007
    },
    "dorm": {
      "width": 576,
      "height": 768,
      "source_count": 1179648,
      "final_count": 1750098,
      "original_prefix_unchanged": true,
      "views": {
        "0": {
          "source": 0,
          "final": 0,
          "new_gaps": 0,
          "rgb_mae_on_original_opaque_pixels_pct": 0.07514371851171024,
          "objects": 0
        },
        "-10": {
          "source": 816,
          "final": 0,
          "new_gaps": 0,
          "rgb_mae_on_original_opaque_pixels_pct": 0.32787969294046243,
          "objects": 370
        },
        "10": {
          "source": 41,
          "final": 0,
          "new_gaps": 0,
          "rgb_mae_on_original_opaque_pixels_pct": 0.4677209168038188,
          "objects": 41
        },
        "-22": {
          "source": 32948,
          "final": 12952,
          "new_gaps": 0,
          "rgb_mae_on_original_opaque_pixels_pct": 0.3246311741706925,
          "objects": 21687
        },
        "22": {
          "source": 17804,
          "final": 7480,
          "new_gaps": 0,
          "rgb_mae_on_original_opaque_pixels_pct": 0.7051774793693559,
          "objects": 16213
        }
      },
      "side_view_sum": {
        "source": 51609,
        "final": 20432,
        "reduction_pct": 60.41000600670425,
        "objects": 38311
      },
      "objects_count": 1623043
    }
  }
};
