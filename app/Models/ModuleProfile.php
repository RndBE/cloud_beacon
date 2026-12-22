<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** Name, description and photo of one module card on the Models page. */
class ModuleProfile extends Model
{
    /** The cards that exist; a card groups one or more ModuleFirmware models. */
    public const KEYS = ['security-system', 'gcm'];

    protected $fillable = ['key', 'name', 'description', 'image'];
}
