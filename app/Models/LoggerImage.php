<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** One image a camera posted for a logger; the file lives on the private 'local' disk. */
class LoggerImage extends Model
{
    protected $fillable = ['logger_id', 'path', 'size'];
}
